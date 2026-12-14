// The providers plugin's contract for server code (`@earendil-works/p4/v1/server/providers`): pi-ai's providers
// the built-in kinds sign in with (`ModelProviderTypes`), where a model provider kind defines its models
// (`ModelDefinitions`), whether a list offers a model (`listOffers`), and the sign-in flow over a pi-ai provider's
// login (`piAiFlow`).
// The model providers' store, one provider's account models and the computation of which model providers reach some
// agents are the plugin's own (`own.server.ts`).

import {
	type Context,
	type Ctx,
	type JsonValue,
	type KindName,
	method,
	nul,
	obj,
	oneOf,
	type P4Principal,
	type PluginName,
	type Provider,
	str,
	type TableItem,
	ThingId,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { type ModelId, type ProviderId, type ProviderTypeId, RequestAuth } from "./contract.ts";
import { providersPlugin } from "./plugin.ts";

export { piAiFlow } from "./credential-flows.ts";
export { listOffers } from "./list-offers.ts";

/**
 * The Radius plugin's credential in Secrets under its own thing, refreshed like a standalone model provider's.
 * The plugin serializes its choices and gives each a fresh `signIn`: only that choice's authorization is answered.
 * Server code only, after the owner's check. `current` never carries a token.
 */
export const RadiusCredentials = providersPlugin.local("radius-credentials", {
	// 2: `credential`.
	version: 2,
	params: {},
	members: {
		current: union([obj({ signIn: str(), status: oneOf("signedIn", "signInAgain") }), nul()]),
		/** Selects the opaque Secrets token the Radius plugin saved after verifying the owner's OAuth identity. */
		signIn: method(obj({ thing: ThingId, token: str({ min: 1 }), signIn: str({ min: 1 }) })),
		signOut: method(obj({})),
		authorize: method(obj({ signIn: str({ min: 1 }) }), RequestAuth),
		/**
		 * Sign-in `signIn`'s stored pi-ai credential, plaintext, for a restore to carry over; `null` once it is not
		 * current or can't be read here (a restored Pi's, sealed with the old machine's key).
		 */
		credential: method(obj({ signIn: str({ min: 1 }) }), union([unknown(), nul()])),
	},
});

/**
 * What the Radius plugin contributes for the model provider it links to its sign-in. Only `maker` makes one;
 * `authorize` gives the verified sign-in's request auth, and `gone` hears of a deletion before the link is cleared.
 */
export type RadiusProviderAccessValue = {
	readonly maker: PluginName;
	readonly status: "signedIn" | "signInAgain";
	authorize(context: Context): Promise<RequestAuth>;
	gone(provider: ProviderId, ctx: Ctx<P4Principal>): Promise<void>;
};

/** The one Radius plugin's model access; absent without that plugin. */
export const RadiusProviderAccess = providersPlugin.registry<
	RadiusProviderAccessValue,
	RadiusProviderAccessValue | undefined
>("radius-provider-access", { version: 1 });

/**
 * A pi-ai provider the built-in kinds sign in, refresh and list models with: its id (`providerType`), its name, and
 * loading it (its module imported at the first call, the same provider answered after it), so the server holds only the
 * providers in use.
 */
export type ModelProviderType = {
	readonly providerType: ProviderTypeId;
	readonly name: string;
	load(): Promise<Provider>;
};

/** pi-ai's providers the built-in kinds use, by provider id (the first by plugin name wins). */
export const ModelProviderTypes = providersPlugin.registry<
	readonly ModelProviderType[],
	ReadonlyMap<ProviderTypeId, TableItem<ModelProviderType>>
>("model-provider-types", { version: 1 });

/**
 * Where a model provider kind's models are defined: its kind's name, and model `model` of its thing `provider` as
 * pi-ai's definition (plain JSON), as the thing's account has it now (`undefined`: it has no such model).
 * `SessionModels` answers a session's worker from it, for every kind implementing the interface (a built-in kind's
 * entry reads its account; a test kind's or a third party's its own data).
 */
export type ModelDefinitionSource = {
	readonly kind: KindName;
	definition(provider: ProviderId, model: ModelId, ctx: Ctx<P4Principal>): Promise<JsonValue | undefined>;
};

/** The model definitions by kind name: one entry per kind; the first by plugin name wins, a duplicate is reported. */
export const ModelDefinitions = providersPlugin.registry<
	readonly ModelDefinitionSource[],
	ReadonlyMap<KindName, TableItem<ModelDefinitionSource>>
>("model-definitions", { version: 1 });
