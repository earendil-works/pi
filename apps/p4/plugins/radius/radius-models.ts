// Radius's models in Pi on the server (`RadiusModels`, a model provider): its kind's object, whose `models` list
// Radius's models while the Pi is signed in (none otherwise; `info.catalog` says when they can't be read) and whose
// `authorize` gives the Pi's sign-in's fresh bearer (the sign-in's own: one refresh and identity check for every
// consumer), `signInAgain` refused (the Pi signs in under Global → Radius); its deletion tells the switch that keeps it
// (`provider-sync.ts`); and its models' definitions for sessions' workers (`RADIUS_MODEL_DEFINITIONS`, the facet's
// `ModelDefinitions` entry). The models are pi-ai's Radius provider's (`RadiusModelsOffered`), read once per object at
// the first sign-in it sees (again at the next change of the sign-in while a read failed) (never while signed out: a gateway this Pi can't use loads nothing); Radius's live catalog
// is planned ([ERNDL-1730 Live model catalogs]).

import {
	type Context,
	constant,
	type FacetHost,
	invalid,
	type JsonValue,
	method,
	obj,
	type P4Principal,
	reportError,
	unknown,
} from "@earendil-works/p4/v1";
import {
	ModelCatalog,
	ModelId,
	type ModelInfo,
	type ModelProviderInfo,
	type ModelsRefreshedAt,
} from "@earendil-works/p4/v1/providers";
import { thingServer } from "@earendil-works/p4/v1/server";
import {
	type ModelDefinitionSource,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
} from "@earendil-works/p4/v1/server/providers";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import { type AccountState, RadiusModels } from "./contract.ts";
import { messages } from "./messages.ts";
import { RADIUS_PROVIDER } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { radiusError } from "./problems.ts";
import { ProviderSync } from "./provider-sync.ts";
import { radiusProviderLoader } from "./radius-provider.ts";

/**
 * The models Radius's models in Pi offer now, while the Pi is signed in to Radius (none otherwise): pi-ai's Radius
 * provider's, as summaries (`rows`, the rows the kind's `models` list reads), whether they can be listed (`catalog`:
 * failed while pi-ai's Radius provider can't be read) and one of them as its definition (plain JSON; `null`: not
 * offered). Server code of this plugin only.
 */
export const RadiusModelsOffered = radiusPlugin.local("models-offered", {
	// 2: the models an ordered member and a definition by id (they were two parallel arrays in one value), and a read
	// that failed told as data (`catalog`).
	version: 2,
	params: {},
	members: { rows: ModelRows, catalog: ModelCatalog, definition: method(obj({ model: ModelId }), unknown()) },
});

/** pi-ai's Radius models as read: their summaries, and their definitions (plain JSON) by id. */
type Shipped = { readonly infos: ModelInfo[]; readonly definitions: ReadonlyMap<string, JsonValue> };

/** pi-ai's Radius models: not read yet, read, or a read that failed (tried again at the sign-in's next change). */
type Read =
	| { readonly kind: "unread" }
	| { readonly kind: "read"; readonly shipped: Shipped }
	| { readonly kind: "failed"; readonly catalog: ModelCatalog };

/** Not read yet. */
const UNREAD: Read = { kind: "unread" };

/** No models offered (signed out, or not read). Never changed. */
const NO_MODELS: ModelInfo[] = [];

/** The models listed (the rows say which). */
const LISTED: ModelCatalog = { kind: "listed" };
/** Radius's models have no live catalog here: nothing refreshed, nothing to refresh. */
const NO_REFRESH = constant<ModelsRefreshedAt>({ kind: "none" });

/** The provider's name as people know it. */
const PROVIDER_NAME = "Radius";

/** The kind's model definitions (`ModelDefinitions`): model `model` as offered now (`undefined`: not offered). */
export const RADIUS_MODEL_DEFINITIONS: ModelDefinitionSource = {
	kind: RadiusModels.name,
	definition: async (_thing, model, ctx) => {
		const offered = await ctx.get(RadiusModelsOffered, {});
		// The definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
		return ((await offered.definition({ model }, ctx)) ?? undefined) as JsonValue | undefined;
	},
};

/** Serves `RadiusModelsOffered` and the kind's object on `host`. */
export function serveRadiusModels(host: FacetHost<P4Principal>): void {
	host.serve(RadiusModelsOffered, (_params, self) => {
		const login = self.get(RadiusAccountSignIn, {});
		const radius = radiusProviderLoader();
		const read = self.writable<Read>(UNREAD);
		/** Reads the models once the Pi is signed in (its gateway one pi-ai's provider can use), until one read worked. */
		const load = async (context: Context) => {
			if (read.value.kind === "read" || login.account.value.status !== "signedIn") return;
			try {
				const models = (await radius()).getModels();
				read.set({
					kind: "read",
					shipped: {
						infos: models.map(modelInfo),
						definitions: new Map(models.map((model) => [model.id, modelDefinition(model)])),
					},
				});
			} catch (error) {
				reportError("radius: Radius's models were not read", error, context);
				const details = error instanceof Error ? error.message : String(error);
				read.set({
					kind: "failed",
					catalog: { kind: "failed", message: messages.message("modelsUnlisted"), details },
				});
			}
		};
		self.open(load, () => {});
		self.on(login.account, async (_call, ctx) => load(ctx));
		/** The models offered now: read, and the Pi signed in. */
		const offeredNow = (account: AccountState, now: Read) =>
			account.status === "signedIn" && now.kind === "read" ? now.shipped : null;
		return {
			rows: modelRows(
				self,
				self.derive([login.account, read], ([account, now]) => offeredNow(account, now)?.infos ?? NO_MODELS),
			),
			catalog: self.derive([login.account, read], ([account, now]) =>
				account.status === "signedIn" && now.kind === "failed" ? now.catalog : LISTED,
			),
			definition: async ({ model }) => offeredNow(login.account.value, read.value)?.definitions.get(model) ?? null,
		};
	});
	thingServer(host, RadiusModels, {
		implement: ({ self }) => {
			const login = self.get(RadiusAccountSignIn, {});
			const offered = self.get(RadiusModelsOffered, {});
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
					const access = login.access.value;
					if (access === null) throw radiusError(messages.message("notSignedIn"), "");
					return { auth: { apiKey: await login.token({ signIn: access.signIn }, ctx) }, source: "OAuth" };
				},
				signInAgain: async () => {
					throw invalid("args", "radius: Radius's models sign in under Global → Radius", {
						message: messages.message("modelsSignIn"),
					});
				},
				// Radius's models have no live catalog in Pi yet: nothing to refresh.
				modelsRefreshedAt: NO_REFRESH,
				refreshModels: async () => {
					throw invalid("args", "radius: Radius's models aren't refreshed in Pi", {
						message: messages.message("modelsNoRefresh"),
					});
				},
			};
		},
		/** The switch hears of a deletion (by hand: it turns off). */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ProviderSync, {})).gone({ thing }, ctx);
		},
	});
}
