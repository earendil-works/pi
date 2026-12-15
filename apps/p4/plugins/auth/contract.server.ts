// Auth's server contract (`@earendil-works/p4/v1/server/auth`): sign-in flows, per-person attempts, the handoff to the
// vault and browser returns.

import {
	type AuthEvent,
	type AuthPrompt,
	type AuthRedirect,
	type AuthRedirectRequest,
	type Ctx,
	invalid,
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
import { MAX_SECRET_VALUE_BYTES, Secrets } from "@earendil-works/p4/v1/server/secrets";
import { Attempt, AttemptId, FlowName, LoginSource, PromptId, SignInWay } from "./contract.ts";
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

/**
 * The route the browser comes back to from a provider's sign-in page (`GET`, public): Auth's one callback, which
 * delivers every return an `OAuthReturnReceiver` expects; a flow returning the browser to Pi names it on the attempt's
 * `browserOrigin`.
 */
export const OAUTH_CALLBACK_PATH = authPlugin.route("callback");

/** Auth's pending browser returns: its callback delivers them, flows expect them (and deliver a pasted one). */
export const OAuthReturnReceiver = authPlugin.registry<OAuthReturnHandler, OAuthReturnHandler | undefined>(
	"oauth-returns",
	{ version: 1 },
);

/**
 * What a flow asks and tells the person while it runs (pi-ai's login interaction). An attempt that knows the page's
 * origin (`browserOrigin`) also catches the browser's redirect (`catchRedirect`) on Pi's own callback route, where the
 * provider accepts that address: pi-ai's browser flows take it as they are.
 */
export type CredentialInteraction = {
	readonly signal: AbortSignal;
	prompt(prompt: AuthPrompt): Promise<string>;
	notify(event: AuthEvent): void;
	catchRedirect?(request: AuthRedirectRequest): Promise<AuthRedirect | undefined>;
};

/**
 * One way a flow signs in: its id (`"oauth"`, `"api_key"`), its label, and whether it starts by sending the browser
 * to the provider's page (`browser`: the sign-in form opens a tab as the person presses Sign in).
 */
export type CredentialMethod = { readonly method: string; readonly label: MessageData; readonly browser?: true };

/**
 * A sign-in flow: its name (a kind's flow is named as the kind, `flowOf`), how it signs in, and running it by `method`
 * (for `thing`, when the flow signs in for one: an MCP server; else `null`), which answers the credential (JSON, held
 * on the server until a make or a sign-in again adopts it). A person's page starts only a sign-in for no thing; one for
 * a thing is started by its kind's server code (`CredentialSignIns.start`), behind the thing's own tick, so a flow
 * checks no person. An attempt makes nothing: whoever adopts it checks the person may (a make's Make, a tick).
 * `failures` says whose words its failures are: `own`, written for the person (the MCP server's), shown as they are;
 * `pi-ai` (the default), pi-ai's login's, written for a terminal and possibly carrying what a provider's server answered,
 * so Auth passes on only what its table of pi-ai's failures keeps and says any other in general words. The default is
 * the safe one: a flow that forgets to say loses its wording, never leaks a provider's answer (a token endpoint's body).
 */
export type CredentialFlow = {
	readonly flow: FlowName;
	readonly methods: readonly CredentialMethod[];
	readonly failures?: "pi-ai" | "own";
	run(
		interaction: CredentialInteraction,
		options: {
			readonly method: string;
			readonly thing: ThingId | null;
			/**
			 * The origin Chord admitted the starting page's link from (its call's `ctx.admittedOrigin`:
			 * `http://127.0.0.1:<port>` on this machine, else `https:`), passed by the server code that starts the
			 * attempt; none for a start no page made.
			 */
			readonly browserOrigin?: string;
			/**
			 * What inside `thing` the sign-in is for, as the kind's server code that started it chose it (`start`'s
			 * `target.value`, JSON Auth never reads: an MCP files thing's server, by its name, address and machine);
			 * none: the thing itself. A flow that takes one carries it back in its credential, so whoever adopts it checks
			 * it.
			 */
			readonly target?: unknown;
		},
		ctx: Ctx<P4Principal>,
	): Promise<JsonValue>;
};

/** The sign-in flows, by flow name: one entry per flow; the first by plugin name wins, a duplicate is reported. */
export const CredentialFlows = authPlugin.registry<
	readonly CredentialFlow[],
	ReadonlyMap<FlowName, TableItem<CredentialFlow>>
>("credential-flows", {
	version: 4,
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
	version: 7,
	params: { person: PersonId },
	members: {
		/** The person's current sign-in: running, finished (its credential waiting), or ended; `null`: none. */
		attempt: union([Attempt, nul()]),
		/**
		 * Starts a sign-in of `flow` by `method` (for `thing`, when the flow signs in for one: its kind's server code,
		 * after its tick), ending the unfinished one, the flow's choice of way answered by `way` (left out: by its
		 * default); answers its id. `browserOrigin`: the starting page's admitted origin; `target`: what inside `thing`
		 * the sign-in is for, by its `key` (the attempt's `target`: what the thing's form resumes by) and its `value`
		 * (`CredentialFlow.run`'s `target`).
		 */
		start: method(
			obj({
				flow: FlowName,
				method: str(),
				way: opt(SignInWay),
				thing: opt(ThingId),
				browserOrigin: opt(str()),
				target: opt(obj({ key: str({ min: 1, max: 4096 }), value: unknown() })),
			}),
			AttemptId,
		),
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

/** The person and flow to claim, and its authorized destination. An unbound attempt was started without a Thing. */
export type SignInDestination = {
	readonly person: PersonId;
	readonly attempt: AttemptId;
	readonly flow: FlowName;
	readonly thing: ThingId;
	readonly binding: "unbound" | "thing";
};

/**
 * Takes the finished sign-in once and stores its JSON in Secrets under `thing`. Trusted server code only, after the
 * consumer's Make or edit permission check. For a new Thing, call from its `making` hook with the ID the hook gets:
 * Secrets accepts a pending make, not an ID chosen before Make. Calling too early can spend the attempt without saving.
 * `prepare` chooses the stored value and non-secret facts for selection. It must not retain or log the plaintext.
 * A mismatch writes nothing and leaves the attempt alone. Once taken, the attempt is spent even if preparation or the
 * vault write fails. The answer is a candidate, not a selected credential: the consumer commits its token with domain
 * checks and metadata, and owns recovery and refresh.
 */
export async function saveSignInCredential<Metadata>(
	{ person, attempt, flow, thing, binding }: SignInDestination,
	prepare: (
		credential: unknown,
	) =>
		| { readonly value: unknown; readonly metadata: Metadata }
		| Promise<{ readonly value: unknown; readonly metadata: Metadata }>,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly token: string; readonly metadata: Metadata; readonly source?: LoginSource }> {
	const signIns = await ctx.get(CredentialSignIns, { person });
	const secrets = await ctx.get(Secrets, {});
	const { credential, source } = await signIns.adopt(
		{ attempt, flow, thing: binding === "thing" ? thing : null },
		ctx,
	);
	const { value, metadata } = await prepare(credential);
	ctx.abortSignal?.throwIfAborted();
	const bytes = credentialBytes(value);
	try {
		const token = await secrets.put({ thing, value: bytes }, ctx);
		return { token, metadata, ...(source === undefined ? {} : { source }) };
	} finally {
		bytes.fill(0);
	}
}

/** Encodes bounded JSON; the caller wipes the returned bytes after writing. */
function credentialBytes(value: unknown): Uint8Array {
	let text: string | undefined;
	try {
		text = JSON.stringify(value);
	} catch {
		// A serialization error may include parts of a credential.
		throw invalid("args", "auth: the credential is not JSON");
	}
	if (text === undefined) throw invalid("args", "auth: the credential is not JSON");
	if (Buffer.byteLength(text, "utf8") > MAX_SECRET_VALUE_BYTES) {
		throw invalid("args", "auth: the credential is too large");
	}
	return Buffer.from(text, "utf8");
}
