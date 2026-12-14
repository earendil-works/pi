// Radius's models in Pi on the server (`RadiusModels`, a model provider): its kind's object, whose `info` lists
// Radius's models while the Pi is signed in (none otherwise) and whose `authorize` gives the Pi's sign-in's fresh
// bearer (the sign-in's own: one refresh and identity check for every consumer), `signInAgain` refused (the Pi signs in
// under Global → Radius); its deletion tells the switch that keeps it (`provider-sync.ts`); and its models' definitions
// for sessions' workers (`RADIUS_MODEL_DEFINITIONS`, the facet's `ModelDefinitions` entry). The models are pi-ai's
// Radius provider's (`RadiusModelsOffered`), read once per object at the first sign-in it sees (never while signed out:
// a gateway this Pi can't use loads nothing); Radius's live catalog is planned ([ERNDL-1730 Live model catalogs]).

import {
	arr,
	type FacetHost,
	invalid,
	type JsonValue,
	nul,
	obj,
	type P4Principal,
	reportError,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { ModelInfo, type ModelProviderInfo } from "@earendil-works/p4/v1/providers";
import { thingServer } from "@earendil-works/p4/v1/server";
import { type ModelDefinitionSource, modelDefinition, modelInfo } from "@earendil-works/p4/v1/server/providers";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import { RadiusModels } from "./contract.ts";
import { messages } from "./messages.ts";
import { RADIUS_PROVIDER } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { radiusError } from "./problems.ts";
import { ProviderSync } from "./provider-sync.ts";
import { radiusProviderLoader } from "./radius-provider.ts";

/**
 * The models Radius's models in Pi offer now: pi-ai's Radius provider's, as definitions (plain JSON) and as summaries,
 * while the Pi is signed in to Radius; `null` otherwise. Server code of this plugin only.
 */
export const RadiusModelsOffered = radiusPlugin.local("models-offered", {
	version: 1,
	params: {},
	members: { models: union([nul(), obj({ definitions: arr(unknown()), infos: arr(ModelInfo) })]) },
});

/** The provider's name as people know it. */
const PROVIDER_NAME = "Radius";

/** The kind's model definitions (`ModelDefinitions`): model `model` as offered now (`undefined`: not offered). */
export const RADIUS_MODEL_DEFINITIONS: ModelDefinitionSource = {
	kind: RadiusModels.name,
	definition: async (_thing, model, ctx) => {
		const models = (await ctx.get(RadiusModelsOffered, {})).models.value;
		const at = models?.infos.findIndex((info) => info.model === model) ?? -1;
		// The definitions are plain JSON (`modelDefinition` made them so; `unknown` in the schema).
		return models === null || at < 0 ? undefined : (models.definitions[at] as JsonValue);
	},
};

/** Serves `RadiusModelsOffered` and the kind's object on `host`. */
export function serveRadiusModels(host: FacetHost<P4Principal>): void {
	host.serve(RadiusModelsOffered, (_params, self) => {
		const login = self.get(RadiusAccountSignIn, {});
		const radius = radiusProviderLoader();
		const shipped = self.writable<{ definitions: JsonValue[]; infos: ModelInfo[] } | null>(null);
		/** Reads the models once the Pi is signed in (its gateway one pi-ai's provider can use), once. */
		const load = async () => {
			if (shipped.value !== null || login.account.value.status !== "signedIn") return;
			const models = (await radius()).getModels();
			shipped.set({ definitions: models.map(modelDefinition), infos: models.map(modelInfo) });
		};
		self.open(load, () => {});
		self.on(login.account, async (_call, ctx) => {
			await load().catch((error: unknown) => reportError("radius: Radius's models were not read", error, ctx));
		});
		return {
			models: self.derive([login.account, shipped], ([account, models]) =>
				account.status === "signedIn" ? models : null,
			),
		};
	});
	thingServer(host, RadiusModels, {
		implement: ({ self }) => {
			const login = self.get(RadiusAccountSignIn, {});
			const offered = self.get(RadiusModelsOffered, {});
			return {
				info: self.derive(
					[login.account, offered.models],
					([account, models]): ModelProviderInfo => ({
						providerType: RADIUS_PROVIDER,
						providerName: PROVIDER_NAME,
						method: "oauth",
						status: account.status === "signedIn" ? "signedIn" : "signInAgain",
						models: models?.infos ?? [],
					}),
				),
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
			};
		},
		/** The switch hears of a deletion (by hand: it turns off). */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ProviderSync, {})).gone({ thing }, ctx);
		},
	});
}
