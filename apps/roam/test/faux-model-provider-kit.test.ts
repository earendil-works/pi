// The test model provider kind (`/v1/testing`'s `TEST_MODEL_PROVIDER`, `pi.test-model-provider.faux`) against
// `ModelProviderV3`'s contract test kit (`modelProviderCases`): made by the owner in a session's place, held by the
// owner (Manage), a Viewer of Pi and the session's agents; a person let in nowhere is refused. Its models have no live
// catalog: `modelsRefreshedAt` `none`, `refreshModels` refused.

import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	modelProviderCases,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { FauxModelProvider } from "./faux-model-provider.ts";

modelProviderCases(FauxModelProvider.name, async (t) => {
	const s = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	t.after(() => s.close(context));
	const maker = await owner(s, context);
	const store = await thingsStore(s.host, context);
	const workspace = sessionOf(
		await store.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				workspace: store.pi,
				name: "Kit",
				input: {},
				by: { kind: "person", person: maker.person },
			},
			context,
		),
	);
	const provider = await testModelProvider(s, { workspace, by: maker }, context);
	return {
		host: s.host,
		Kind: FauxModelProvider,
		workspace,
		provider,
		maker,
		reader: await person(s, { name: "Bob", in: [store.pi], role: "viewer" }, context),
		outsider: await person(s, { name: "Carl" }, context),
		agent: { kind: "worker", session: workspace },
	};
});
