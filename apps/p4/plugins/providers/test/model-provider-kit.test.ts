// The built-in model provider kinds against `ModelProviderV3`'s contract test kit (`modelProviderCases`,
// `/v1/testing`): what every model provider kind keeps, for a provider a person made with an API key; one with a live
// catalog (a stand-in for pi.dev), one without (the server fetches none).

import { modelProviderCases } from "@earendil-works/p4/v1/testing";
import { BUILT_IN_MODEL_PROVIDERS } from "../contract.ts";
import { catalogStandIn } from "./catalog-stand-in.ts";
import { providersServer } from "./server-world.ts";

// Two of pi-ai's providers made with an API key: their objects are one implementation, so two suffice.
for (const [kind, catalog] of [
	["pi.providers.anthropic", true],
	["pi.providers.openai", false],
] as const) {
	const Kind = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === kind)!;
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
