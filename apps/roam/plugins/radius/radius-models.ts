// Radius's models in Pi on the server (`RadiusModels`, a model provider).
// `authorize` gives the Pi's sign-in's own fresh bearer: one refresh and identity check for every consumer;
// `signInAgain` is refused (the Pi signs in under Global → Radius). The models are the gateway's list for the current
// sign-in's organization (`GatewayModels`), pi-ai's shipped Radius list until the sign-in has one; none while signed out,
// when `modelsRefreshedAt` is `none` and `refreshModels` refused: a gateway this Pi can't use loads nothing.
// `authorize` is refused while the account's `models` switch is off or a lock on the account is being applied or held
// closed (`effectsOpen`).

import {
	arr,
	BACKGROUND_CONTEXT,
	type FacetHost,
	invalid,
	type JsonValue,
	method,
	obj,
	type PiRoamPrincipal,
	unknown,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	ModelCatalog,
	ModelId,
	type ModelInfo,
	type ModelProviderInfo,
	ModelsRefreshedAt,
	PromptCache,
	messages as providersMessages,
	TypedModelInfo,
} from "@earendil-works/pi-roam/v1/providers";
import { effectsOpen, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	type ModelDefinitionSource,
	ModelRows,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { type AccountAccess, RadiusAccountSignIn } from "./account-sign-in.ts";
import { type AccountState, RadiusAccount, RadiusModels } from "./contract.ts";
import { GatewayModels, type Listing, NO_LISTING, NOT_REFRESHED } from "./gateway-models.ts";
import { messages } from "./messages.ts";
import { modelsLists } from "./models-lists.ts";
import { RADIUS_PROVIDER } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { radiusError } from "./problems.ts";
import { ProviderSync } from "./provider-sync.ts";

/**
 * The models Radius's models in Pi offer now, while the Pi is signed in to Radius (none otherwise), as the gateway
 * lists them for the sign-in (pi-ai's shipped Radius list until it has a list): their summaries (`rows`, the rows the
 * kind's `models` list reads), whether they can be listed (`catalog`: failed while pi-ai's Radius provider can't be
 * read), its image and classifier models apart (`typed`), when the gateway's list was last fetched (`refreshedAt`: `never` while there is none yet, `none` without a
 * usable sign-in), one of them as its definition (plain JSON; `null`: not offered), and a fetch now (`refresh`, refused
 * without a usable sign-in, and with its words when it fails). Server code of this plugin only.
 */
export const RadiusModelsOffered = radiusPlugin.local("models-offered", {
	// The models an ordered member and a definition by id, a read that failed told as data (`catalog`), and the
	// gateway's list with `refreshedAt` and `refresh`. 4: `typed`.
	version: 4,
	params: {},
	members: {
		rows: ModelRows,
		typed: arr(TypedModelInfo),
		catalog: ModelCatalog,
		refreshedAt: ModelsRefreshedAt,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
	},
});

/** No models offered (signed out, or not restored yet). Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** No image or classifier models offered. Never changed. */
const NO_TYPED: TypedModelInfo[] = [];

/** The models listed (the rows say which). */
const LISTED: ModelCatalog = { kind: "listed" };

/** No usable sign-in: nothing refreshed, nothing to refresh. */
const NO_REFRESH: ModelsRefreshedAt = { kind: "none" };

/** The provider's prompt cache settings: pi's defaults until its Manage changes them. */
const PromptCacheValue = radiusPlugin.thingValue(RadiusModels, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

/** The provider's name as people know it. */
const PROVIDER_NAME = "Radius";

/**
 * The kind's model definitions (`ModelDefinitions`): model `model` as offered now (`undefined`: not offered), and the
 * image and classifier models offered now.
 */
export const RADIUS_MODEL_DEFINITIONS: ModelDefinitionSource = {
	kind: RadiusModels.name,
	definition: async (_thing, model, ctx) => {
		const offered = await ctx.get(RadiusModelsOffered, {});
		// The definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
		return ((await offered.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
	},
	typed: async (_thing, ctx) => (await ctx.get(RadiusModelsOffered, {})).typed.value,
};

/** Serves `RadiusModelsOffered` and the kind's object on `host`. */
export function serveRadiusModels(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RadiusModelsOffered, (_params, self) => {
		const login = self.get(RadiusAccountSignIn, {});
		const listing = self.writable<Listing>(NO_LISTING);
		const gateway = new GatewayModels(modelsLists(self), listing, (signIn, ctx) => login.token({ signIn }, ctx));
		// Live once the sign-in's saved list is restored: a restart shows it at once, offline too.
		self.open(
			(ctx) => {
				// Aborted at the object's end, before Chord drains its work: a hanging check must not hold the drain.
				if (ctx.abortSignal !== undefined) gateway.endsWith(ctx.abortSignal);
				gateway.usable(login.account.value.status === "signedIn");
				return gateway.follow(login.access.value?.signIn ?? null, ctx);
			},
			() => {},
		);
		self.on(login.access, async ({ value }, ctx) => gateway.follow(value?.signIn ?? null, ctx));
		self.on(login.account, async ({ value }) => gateway.usable(value.status === "signedIn"));
		self.onLive((ctx) => gateway.schedule(ctx));
		const sources = [login.account, login.access, listing] as const;
		return {
			rows: modelRows(
				self,
				self.derive(sources, ([account, access, all]) => {
					const now = shown(account, access, all);
					return now?.kind === "listed" ? now.infos : NO_MODELS;
				}),
			),
			typed: self.derive(sources, ([account, access, all]) => {
				const now = shown(account, access, all);
				return now?.kind === "listed" ? now.typed : NO_TYPED;
			}),
			catalog: self.derive(sources, ([account, access, all]) => {
				const now = shown(account, access, all);
				return now?.kind === "failed" ? now.catalog : LISTED;
			}),
			refreshedAt: self.derive(sources, ([account, access, all]) => {
				// No usable sign-in: nothing to refresh (the Settings face then shows no time and no Refresh).
				if (account.status !== "signedIn" || access === null) return NO_REFRESH;
				const now = shown(account, access, all);
				return now?.kind === "listed" ? now.refreshedAt : NOT_REFRESHED;
			}),
			definition: async ({ model }) => {
				const now = shown(login.account.value, login.access.value, listing.value);
				return (now?.kind === "listed" ? now.definitions.get(model) : undefined) ?? null;
			},
			refresh: async () => {
				if (login.account.value.status !== "signedIn" || login.access.value === null)
					throw radiusError(messages.message("notSignedIn"), "");
				// Runs to its end whether or not its caller still waits: a sign-in change or the object's end stops it.
				const outcome = await gateway.check(BACKGROUND_CONTEXT);
				switch (outcome.kind) {
					case "done":
						return null;
					case "failed":
						// The providers plugin's words for any model provider's failed Refresh.
						throw radiusError(providersMessages.message("refreshFailed"), outcome.reason);
					case "signedOut":
						throw radiusError(messages.message("notSignedIn"), "");
					case "superseded":
						throw radiusError(messages.message("signedInAgain"), "");
				}
			},
		};
	});
	thingServer(host, RadiusModels, {
		// Device policy may restrict making the account's models (`make`: only the plugin's server make makes them).
		policy: { restrict: {} },
		values: [PromptCacheValue],
		implement: ({ thing, self }) => {
			const login = self.get(RadiusAccountSignIn, {});
			const offered = self.get(RadiusModelsOffered, {});
			const sync = self.get(ProviderSync, {});
			const open = effectsOpen(self, RadiusAccount.name);
			const promptCache = PromptCacheValue.at(self, thing);
			return {
				info: self.derive(
					[login.account, offered.catalog],
					([account, catalog]): ModelProviderInfo => ({
						providerType: RADIUS_PROVIDER,
						providerName: PROVIDER_NAME,
						method: "oauth",
						status: account.status === "signedIn" ? "signedIn" : "signInAgain",
						catalog,
					}),
				),
				// Read whole: a model list shows every model of its provider.
				models: self.list("models", offered.rows).value,
				authorize: async (_args, ctx) => {
					// A kept row restored while its removal waits isn't usable: the switch off, or a lock on the account
					// being applied or held closed.
					if (!sync.on.value) throw radiusError(messages.message("modelsOff"), "");
					if (!open.value) throw radiusError(messages.message("accountPolicyApplying"), "");
					const access = login.access.value;
					if (access === null) throw radiusError(messages.message("notSignedIn"), "");
					return { auth: { apiKey: await login.token({ signIn: access.signIn }, ctx) }, source: "OAuth" };
				},
				signInAgain: async () => {
					throw invalid("args", "radius: Radius's models sign in under Global → Radius", {
						message: messages.message("modelsSignIn"),
					});
				},
				// A member is a derive (the reference's member is the other object's).
				modelsRefreshedAt: self.derive([offered.refreshedAt], ([at]) => at),
				refreshModels: (_args, ctx) => offered.refresh({}, ctx),
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
		/** The switch hears of a deletion (by hand: it turns off). */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ProviderSync, {})).gone({ thing }, ctx);
		},
	});
}

/** What the object shows: the listing of the sign-in in effect, while the Pi is signed in; `null` otherwise. */
function shown(account: AccountState, access: AccountAccess, now: Listing): Exclude<Listing, { kind: "none" }> | null {
	if (account.status !== "signedIn" || now.kind === "none" || now.signIn !== access?.signIn) return null;
	return now;
}
