// Server-only external authentication: plugins contribute flows and adopt their authorized callers' attempts.

import {
	type AuthEvent,
	type AuthPrompt,
	type Ctx,
	type JsonValue,
	type MessageData,
	method,
	nul,
	obj,
	type P4Principal,
	PersonId,
	str,
	type TableItem,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { Attempt, AttemptId, FlowName, PromptId } from "./contract.ts";
import { authPlugin } from "./plugin.ts";

/** What a flow asks and tells the person while it runs (pi-ai's login interaction). */
export type CredentialInteraction = {
	readonly signal: AbortSignal;
	/** Questions are sent to the page; answers go only to the flow. */
	prompt(prompt: AuthPrompt): Promise<string>;
	/** Notices are visible on the page. Never include credentials or private diagnostic payloads. */
	notify(event: AuthEvent): void;
};

/** One way a flow signs in: its id (`"oauth"`, `"api_key"`) and its label. */
export type CredentialMethod = { readonly method: string; readonly label: MessageData };

/**
 * A sign-in flow: its name (typically its consumer's kind name), how it signs in, and running it, which
 * answers the credential (JSON, held on the server until a make or a sign-in again adopts it).
 */
export type CredentialFlow = {
	readonly flow: FlowName;
	readonly methods: readonly CredentialMethod[];
	run(
		interaction: CredentialInteraction,
		options: { readonly method: string },
		ctx: Ctx<P4Principal>,
	): Promise<JsonValue>;
};

/** The sign-in flows, by flow name: one entry per flow; the first by plugin name wins, a duplicate is reported. */
export const CredentialFlows = authPlugin.registry<
	readonly CredentialFlow[],
	ReadonlyMap<FlowName, TableItem<CredentialFlow>>
>("credential-flows", { version: 1 });

/** A finished sign-in, adopted: its flow and credential. */
const Adopted = obj({ flow: FlowName, credential: unknown() });

/**
 * Person `person`'s sign-ins (`person`: their id), in memory: the one running (`attempt`) and the credentials of
 * finished ones, each waiting for the make or sign-in again that adopts it. Trusted server code only: consumers
 * check the caller's identity and permission for the destination Thing, including account identity constraints
 * on reconnect, before saving a credential.
 */
export const CredentialSignIns = authPlugin.local("credential-sign-ins", {
	version: 1,
	params: { person: PersonId },
	members: {
		/** The person's current sign-in: running, finished (its credential waiting), or ended; `null`: none. */
		attempt: union([Attempt, nul()]),
		/** Starts a sign-in of `flow` by `method`, ending the unfinished one; answers its id. */
		start: method(obj({ flow: FlowName, method: str() }), AttemptId),
		/** Answers the running sign-in's question `prompt`. */
		answer: method(obj({ prompt: PromptId, value: str({ max: 100_000 }) })),
		/** Ends sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: AttemptId })),
		/**
		 * Takes this person's finished sign-in once. Refuses unfinished, used, expired or foreign attempts.
		 * The consumer checks the returned flow before using the credential.
		 */
		adopt: method(obj({ attempt: AttemptId }), Adopted),
		/** Holds `credential` of `flow` as a finished sign-in of this person, for server code's own make; its id. */
		hold: method(obj({ flow: FlowName, credential: unknown() }), AttemptId),
	},
});
