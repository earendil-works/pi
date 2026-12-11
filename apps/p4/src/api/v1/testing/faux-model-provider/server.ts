// The test model provider on the server: its own store (each thing's script), its `info` (signed in, its two faux
// models), `authorize` (the script in the request's environment, no key), `signInAgain` refused (nothing to sign in
// to), and its models' definitions (`ModelDefinitions`).

import {
	arr,
	constant,
	defineFacet,
	invalid,
	json,
	method,
	obj,
	opt,
	str,
	ThingId,
	type Tx,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { ModelDefinitions } from "@earendil-works/p4/v1/server/providers";
import { FAUX_MODELS, FAUX_PROVIDER, FauxModelProvider, fauxPlugin, SCRIPT_ENV } from "./contract.ts";

/** Each test model provider's script. */
const Scripts = fauxPlugin.table("scripts", {
	version: 1,
	columns: { thing: ThingId, script: json(arr(str()), { version: 1 }) },
	key: ["thing"],
});

/** The store of the scripts (server code of this plugin). */
const ScriptStore = fauxPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ thing: ThingId, script: opt(arr(str())) })),
		get: method(obj({ thing: ThingId }), arr(str())),
		remove: method(obj({ thing: ThingId })),
	},
});

/** The models as `info` shows them. */
const INFOS = FAUX_MODELS.map(({ id, name, reasoning, contextWindow, cost }) => ({
	model: id,
	name,
	reasoning,
	contextWindow,
	cost,
}));

export default defineFacet((host, self) => {
	host.serve(ScriptStore, (_params, object) => {
		const scripts = object.table(Scripts);
		const read = (thing: ThingId, tx: Tx) => tx.get(scripts, { thing });
		return {
			put: ({ thing, script }, ctx) =>
				object.tx(async (tx) => {
					tx.put(scripts, { thing, script: script ?? ["ok"] });
					return null;
				}, ctx),
			get: ({ thing }, ctx) => object.tx(async (tx) => (await read(thing, tx))?.script ?? ["ok"], ctx),
			remove: ({ thing }, ctx) =>
				object.tx(async (tx) => {
					tx.delete(scripts, { thing });
					return null;
				}, ctx),
		};
	});
	thingServer(host, FauxModelProvider, {
		implement: ({ thing, self: object }) => {
			const store = object.get(ScriptStore, {});
			return {
				info: constant({
					providerType: FAUX_PROVIDER,
					providerName: "Faux",
					method: "api_key" as const,
					status: "signedIn" as const,
					models: INFOS,
				}),
				authorize: async (_args, ctx) => ({
					auth: { apiKey: "test" },
					env: { [SCRIPT_ENV]: JSON.stringify(await store.get({ thing }, ctx)) },
				}),
				signInAgain: async () => {
					throw invalid("args", "pi.test-model-provider: nothing to sign in to");
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(ScriptStore, {})).put({ thing, script: input.script }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(ScriptStore, {})).remove({ thing }, ctx);
		},
	});
	self.contribute(ModelDefinitions, [
		{
			kind: FauxModelProvider.name,
			definition: async (_thing, model) => FAUX_MODELS.find(({ id }) => id === model),
		},
	]);
});
