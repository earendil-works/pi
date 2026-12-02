// The providers plugin on the server (target §7, §14, §15): the model provider interface's owner, one kind per pi-ai
// built-in provider (`model-provider.ts`) over the model providers' store (`model-provider-store.ts`), the sign-in
// flows (one per built-in kind, `credential-flows.ts`) and the people's attempts (`credential-sign-ins.ts`), each model
// provider's account and models (`model-provider-account.ts`, `model-provider-models.ts`), and which model providers
// reach a session's agent or a new session's agents (`session-models.ts`).

import { defineFacet, type Provider } from "@earendil-works/p4/v1";
import { builtinProviders, thingInterface } from "@earendil-works/p4/v1/server";
import {
	CredentialFlows,
	type ModelDefinitionSource,
	ModelDefinitions,
	ModelProviderTypes,
} from "./contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1 } from "./contract.ts";
import { modelProviderFlow, serveCredentialFlows } from "./credential-flows.ts";
import { serveCredentialSignIns } from "./credential-sign-ins.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { serveBuiltInKind } from "./model-provider.ts";
import { accountDefinition, serveModelProviderAccount } from "./model-provider-account.ts";
import { serveModelProviderModels } from "./model-provider-models.ts";
import { serveModelProviderStore } from "./model-provider-store.ts";
import { firstByKey } from "./registries.ts";
import { serveSessionModels } from "./session-models.ts";

export default defineFacet((host, self) => {
	thingInterface(host, ModelProviderV1);
	host.serve(ModelProviderTypes, { compose: firstByKey((provider: Provider) => provider.id) });
	host.serve(ModelDefinitions, { compose: firstByKey((source: ModelDefinitionSource) => source.kind) });
	serveCredentialFlows(host);
	serveModelProviderStore(host);
	serveCredentialSignIns(host);
	serveModelProviderAccount(host);
	serveModelProviderModels(host);
	serveSessionModels(host);
	// pi-ai's built-in providers, made once per load of this facet: each kind closes over its own.
	const providers = new Map(builtinProviders().map((provider) => [provider.id, provider]));
	const flows = [];
	for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
		// The kinds are declared from `BUILT_IN_PROVIDERS`, which a test pins to `builtinProviders()` both ways.
		const provider = providers.get(BUILT_IN_PROVIDERS[at]!.id)!;
		serveBuiltInKind(host, Kind, provider);
		flows.push(modelProviderFlow(Kind.name, provider));
	}
	self.contribute(ModelProviderTypes, [...providers.values()]);
	self.contribute(CredentialFlows, flows);
	self.contribute(
		ModelDefinitions,
		BUILT_IN_MODEL_PROVIDERS.map((Kind) => ({ kind: Kind.name, definition: accountDefinition })),
	);
});
