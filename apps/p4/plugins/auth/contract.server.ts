// Auth's server contract (`@earendil-works/p4/v1/server/auth`): sign-in flows, per-person attempts and browser returns.

import {
	type AuthEvent,
	type AuthPrompt,
	type Ctx,
	type JsonValue,
	type MessageData,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	PersonId,
	str,
	type TableItem,
	ThingId,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { Attempt, AttemptId, FlowName, LoginSource, PromptId } from "./contract.ts";
import { authPlugin } from "./plugin.ts";

/** A browser's returned authorization code and state, with the issuer when the provider sent one. */
export type OAuthReturn = { readonly code: string; readonly state: string; readonly iss?: string };

/** A server-only handle for expecting and delivering one browser return. */
export type OAuthReturnHandler = {
	/** Registers fresh state before the browser opens the authorization URL. Aborting or closing settles with null. */
	expect(
		authorization: { readonly state: string; readonly redirectUrl: string },
		signal: AbortSignal,
	): { readonly response: Promise<OAuthReturn | null>; close(): void };
	/** Claims a well-formed return once, matching the transport's origin and exact pathname. A denial settles with null. */
	receive(request: {
		readonly origin: string;
		readonly path: string;
		readonly query: URLSearchParams;
	}): "invalid" | "denied" | "received";
};

/** Auth's pending browser returns, shared by the server's consumers and their callback adapters. */
export const OAuthReturnReceiver = authPlugin.registry<OAuthReturnHandler, OAuthReturnHandler | undefined>(
	"oauth-returns",
	{ version: 1 },
);

/** What a flow asks and tells the person while it runs (pi-ai's login interaction). */
export type CredentialInteraction = {
	readonly signal: AbortSignal;
	prompt(prompt: AuthPrompt): Promise<string>;
	notify(event: AuthEvent): void;
};

/** One way a flow signs in: its id (`"oauth"`, `"api_key"`) and its label. */
export type CredentialMethod = { readonly method: string; readonly label: MessageData };

/**
 * A sign-in flow: its name (a kind's flow is named as the kind, `flowOf`), how it signs in, and running it by `method`
 * (for `thing`, when the flow signs in for one: an MCP server; else `null`), which answers the credential (JSON, held
 * on the server until a make or a sign-in again adopts it). A person's page starts only a sign-in for no thing; one for
 * a thing is started by its kind's server code (`CredentialSignIns.start`), behind the thing's own tick, so a flow
 * checks no person. An attempt makes nothing: whoever adopts it checks the person may (a make's Make, a tick).
 */
export type CredentialFlow = {
	readonly flow: FlowName;
	readonly methods: readonly CredentialMethod[];
	run(
		interaction: CredentialInteraction,
		options: {
			readonly method: string;
			readonly thing: ThingId | null;
			/** The browser's admitted HTTPS origin, trusted by the server code that starts the attempt. */
			readonly browserOrigin?: string;
		},
		ctx: Ctx<P4Principal>,
	): Promise<JsonValue>;
};

/** The sign-in flows, by flow name: one entry per flow; the first by plugin name wins, a duplicate is reported. */
export const CredentialFlows = authPlugin.registry<
	readonly CredentialFlow[],
	ReadonlyMap<FlowName, TableItem<CredentialFlow>>
>("credential-flows", {
	// 2: `run` gets the attempt's `thing`.
	version: 2,
});

/**
 * A finished sign-in, adopted: its flow, the thing it signed in for (`null`: none), its credential, and where the
 * credential comes from when server code held it with a source (`hold`; none: used as stored).
 */
export const Adopted = obj({
	flow: FlowName,
	thing: union([ThingId, nul()]),
	credential: unknown(),
	source: opt(LoginSource),
});

/**
 * Person `person`'s sign-ins (`person`: their id), in memory: the one running (`attempt`) and the credentials of
 * finished ones, each waiting for a while for the make or sign-in again that adopts it. Server code only, with the
 * caller's own person: `CredentialSignIn` forwards a person's page to their own object; a kind starts
 * and adopts a sign-in for its thing behind the thing's tick.
 */
export const CredentialSignIns = authPlugin.local("credential-sign-ins", {
	// 2: a sign-in for a thing (`start`'s `thing`, an attempt's); 3: a held sign-in's `source`.
	// 4: an optional admitted browser origin on the server-only start.
	version: 4,
	params: { person: PersonId },
	members: {
		/** The person's current sign-in: running, finished (its credential waiting), or ended; `null`: none. */
		attempt: union([Attempt, nul()]),
		/**
		 * Starts a sign-in of `flow` by `method` (for `thing`, when the flow signs in for one: its kind's server code,
		 * after its tick), ending the unfinished one; answers its id.
		 */
		start: method(obj({ flow: FlowName, method: str(), thing: opt(ThingId), browserOrigin: opt(str()) }), AttemptId),
		/** Answers the running sign-in's question `prompt`. */
		answer: method(obj({ prompt: PromptId, value: str({ max: 100_000 }) })),
		/** Ends sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: AttemptId })),
		/**
		 * Takes finished sign-in `attempt`'s credential, once (for the thing that will keep it): refused for an attempt
		 * this person has not finished, used or let run out, and (left in place) for one of another flow than `flow` or
		 * for another thing than `thing` when given (`null`: for none).
		 */
		adopt: method(obj({ attempt: AttemptId, flow: opt(FlowName), thing: opt(union([ThingId, nul()])) }), Adopted),
		/**
		 * Holds `credential` of `flow` as a finished sign-in of this person, for server code's own make, with where it
		 * comes from (`source`: an environment variable its key follows; none: used as stored); its id.
		 */
		hold: method(obj({ flow: FlowName, credential: unknown(), source: opt(LoginSource) }), AttemptId),
	},
});
