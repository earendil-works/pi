// The providers plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	arr,
	MessageSchema,
	method,
	nul,
	obj,
	Server,
	type Static,
	str,
	union,
	whileFollowed,
} from "@earendil-works/p4/v1";
import {
	Attempt,
	AttemptId,
	type BUILT_IN_MODEL_PROVIDERS,
	FlowName,
	ModelInfo,
	PromptId,
	ProviderId,
} from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

/** A built-in model provider kind (see `BUILT_IN_MODEL_PROVIDERS`). */
export type BuiltInModelProvider = (typeof BUILT_IN_MODEL_PROVIDERS)[number];

/**
 * One model provider's models (`provider`: its thing's id), one object for every session and page that holds it: its
 * provider's name and, computed and sent only while watched, its account's models, as its `info` gives them. For the
 * server, sessions' workers and any signed-in person: nothing in it is secret or names a workspace or a thing.
 */
export const ModelProviderModels = providersPlugin.remote("model-provider-models", {
	version: 1,
	params: { provider: ProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { providerName: str(), models: whileFollowed(arr(ModelInfo)) },
});

/**
 * The code of `SessionModels.definition`'s refusal of a model its provider doesn't offer (or a provider not listed):
 * the worker records it as refused, and tries any other failure again.
 */
export const NOT_OFFERED = providersPlugin.id("not-offered");

/** A sign-in flow a person may start, and how it signs in (a model provider kind's flow is named as the kind). */
export const FlowChoice = obj({ flow: FlowName, methods: arr(obj({ method: str(), label: MessageSchema })) });

/** A sign-in flow a person may start (see `FlowChoice`). */
export type FlowChoice = Static<typeof FlowChoice>;

/**
 * Signing in, on the person's own page, for any person: the flows there are, the caller's current sign-in and its
 * steps. A finished sign-in's attempt id is what a make or a sign-in again hands over (Make is checked there); the
 * credential stays on the server, with the person who signed in, until then.
 */
export const CredentialSignIn = providersPlugin.remote("credential-sign-in", {
	// 2: an attempt's `thing` (a sign-in its kind started for it); a page from before reloads.
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { flows: arr(FlowChoice), attempt: union([Attempt, nul()]) },
	methods: {
		/**
		 * Starts a sign-in of `flow` by `method`, for no thing (one for a thing starts through the thing), ending the
		 * caller's unfinished one; answers its id.
		 */
		start: method(obj({ flow: FlowName, method: str() }), AttemptId),
		/** Answers the current sign-in's question `prompt`. */
		answer: method(obj({ prompt: PromptId, value: str({ max: 100_000 }) })),
		/** Ends the caller's sign-in `attempt` (a finished one's credential is dropped). */
		cancel: method(obj({ attempt: AttemptId })),
	},
});
