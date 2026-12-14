// The built-in model provider kinds against `ModelProviderV1`'s contract test kit (`modelProviderCases`,
// `/v1/testing`): what every model provider kind keeps, for a provider a person made with an API key.

import { modelProviderCases } from "@earendil-works/p4/v1/testing";
import { BUILT_IN_MODEL_PROVIDERS } from "../contract.ts";
import { providersServer } from "./server-world.ts";

// Two of pi-ai's providers made with an API key: their objects are one implementation, so two suffice.
for (const kind of ["pi.providers.anthropic", "pi.providers.openai"]) {
	const Kind = BUILT_IN_MODEL_PROVIDERS.find(({ name }) => name === kind)!;
	modelProviderCases(kind, async (t) => {
		const s = await providersServer();
		t.after(() => s.close());
		const maker = await s.person("Ann");
		const reader = await s.person("Bob");
		const workspace = await s.workspace("s1");
		const provider = await s.make(maker, workspace, Kind);
		return { host: s.host, Kind, workspace, provider, maker, reader, agent: { kind: "worker", session: workspace } };
	});
}
