// The built-in model provider kinds against the model provider interface's contract test kit (`modelProviderCases`,
// `/v1/testing`, `ModelProviderV5`): what every model provider kind keeps, for a provider a person made with an API
// key; one with a live catalog (a stand-in for pi.dev), one without (the server fetches none); and a configured one,
// whose request names its model and the revision of its definition (`request`).

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { modelProviderCases } from "@earendil-works/pi-roam/v1/testing";
import { builtInModelProviders } from "../contract.ts";
import { ModelProviderAccount, ModelProviderStore } from "../own.server.ts";
import { catalogStandIn } from "./catalog-stand-in.ts";
import { own } from "./own-ids.ts";
import { providersServer } from "./server-world.ts";

// Two of pi-ai's providers made with an API key: their objects are one implementation, so two suffice.
for (const [kind, catalog] of [
	["pi.providers.anthropic", true],
	["pi.providers.openai", false],
] as const) {
	const Kind = builtInModelProviders().find(({ name }) => name === kind)!;
	modelProviderCases(kind, async (t) => {
		const stand = catalog ? await catalogStandIn() : undefined;
		if (stand !== undefined) t.after(() => stand.close());
		const s = await providersServer([], [], { modelCatalogOrigin: stand?.origin });
		t.after(() => s.close());
		const maker = await s.person("Ann");
		const reader = await s.person("Bob");
		const workspace = await s.workspace("s1");
		const outsider = await s.person("Carl", await s.workspace("s2"));
		const provider = await s.make(maker, workspace, Kind);
		return {
			host: s.host,
			Kind,
			workspace,
			provider,
			maker,
			reader,
			outsider,
			agent: { kind: "worker", session: workspace },
		};
	});
}

// A configured Anthropic provider (an override of one model): its auth is per model, `{}` refused.
const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;
modelProviderCases("pi.providers.anthropic, configured", async (t) => {
	const s = await providersServer();
	t.after(() => s.close());
	const maker = await s.person("Ann");
	const reader = await s.person("Bob");
	const workspace = await s.workspace("s1");
	const outsider = await s.person("Carl", await s.workspace("s2"));
	const provider = await s.make(maker, workspace, Anthropic);
	const account = await s.host.get(
		ModelProviderAccount,
		{ provider, providerType: own.providerType("anthropic") },
		context,
	);
	const model = await s.host.root(
		async (ctx) => {
			const ref = await ctx.get(Anthropic.contract, { workspace, thing: provider });
			const watch = await ref.models.watch(ctx);
			await watch.stop();
			return watch.value.rows[0]!.model;
		},
		context,
		{ principal: maker },
	);
	const store = await s.host.get(ModelProviderStore, {}, context);
	await store.setOverride({ provider, owner: true, model, patch: { maxTokens: 1000 } }, context);
	const bound = (await account.bound({ model }, context))!;
	return {
		host: s.host,
		Kind: Anthropic,
		workspace,
		provider,
		maker,
		reader,
		outsider,
		agent: { kind: "worker", session: workspace },
		request: { model, revision: bound.revision },
	};
});
