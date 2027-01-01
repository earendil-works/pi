// The providers plugin on the server (target §7, §14, §15): the model provider interface's owner, its built-in kinds and
// the compatible kind, the providers kept from models.json (`models-keeper.ts`), and the logins a restore carries over
// (`restore-carry-over.ts`).
// pi-ai's providers are declared from the built-in list and each loaded at its first use (a sign-in, a request's auth,
// an account read): the server holds only the providers of its model providers.

import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { ConfigFiles, loadProvider, thingInterface } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows } from "@earendil-works/pi-roam/v1/server/auth";
import { compatibleFlow } from "./compatible-flow.ts";
import {
	type ModelDefinitionSource,
	ModelDefinitions,
	type ModelProviderType,
	ModelProviderTypes,
	ProviderTexts,
} from "./contract.server.ts";
import {
	builtInModelProviders,
	COMPATIBLE_TYPE,
	CompatibleKind,
	ModelProvider,
	type ProviderTypeId,
} from "./contract.ts";
import { labelsOf, piAiFlow } from "./credential-flows.ts";
import { BUILT_IN_PROVIDERS, type BuiltInProvider, providerTypeOf } from "./kinds.ts";
import { serveBuiltInKind, serveCompatibleKind } from "./model-provider.ts";
import { accountDefinition, accountTyped, serveModelProviderAccount } from "./model-provider-account.ts";
import { serveModelProviderModels } from "./model-provider-models.ts";
import { serveModelProviderStore } from "./model-provider-store.ts";
import { ModelsFile } from "./models-file.ts";
import { serveModelsKeeper } from "./models-keeper.ts";
import { servePromptCacheTiers } from "./prompt-cache-tiers.ts";
import { serveProviderCatalog } from "./provider-catalog.ts";
import { serveProviderKeys } from "./provider-keys.ts";
import { serveProviderSetup } from "./provider-setup.ts";
import { serveProviderVariables } from "./provider-variables.ts";
import { firstByKey } from "./registries.ts";
import { contributeCarryOver } from "./restore-carry-over.ts";
import { serveSessionModels } from "./session-models.ts";
import { redactedAnswer } from "./stored-credential.ts";

export default defineFacet((host, self) => {
	// Device policy may restrict the kinds implementing it (an admin's entry for the interface binds them all).
	thingInterface(host, ModelProvider, { restrict: true });
	host.serve(ModelProviderTypes, { compose: firstByKey((type: ModelProviderType) => type.providerType) });
	host.serve(ModelDefinitions, { compose: firstByKey((source: ModelDefinitionSource) => source.kind) });
	host.serve(ProviderTexts, { compose: () => ({ redacted: ({ text, secret }) => redactedAnswer(text, secret) }) });
	serveModelProviderStore(host);
	serveProviderVariables(host);
	serveProviderSetup(host);
	serveProviderKeys(host);
	serveProviderCatalog(host);
	serveModelProviderAccount(host);
	serveModelProviderModels(host);
	servePromptCacheTiers(host);
	serveSessionModels(host);
	serveModelsKeeper(host);
	contributeCarryOver(host);
	// The kinds are declared from `BUILT_IN_PROVIDERS` (pinned to pi-ai's providers by a test), each with its type,
	// loaded once per load of this facet at its first use.
	const types: ModelProviderType[] = [];
	const flows = [];
	const definitions: ModelDefinitionSource[] = [];
	for (const [at, Kind] of builtInModelProviders().entries()) {
		const provider: BuiltInProvider = BUILT_IN_PROVIDERS[at]!;
		const providerType = providerTypeOf(provider);
		const type: ModelProviderType = { providerType, name: provider.name, load: loaderOf(providerType) };
		serveBuiltInKind(host, Kind, type);
		types.push(type);
		flows.push(piAiFlow(flowOf(Kind), labelsOf(provider), type.load));
		definitions.push({
			kind: Kind.name,
			definition: (thing, model, ctx) => accountDefinition(providerType, thing, model, ctx),
			typed: (thing, ctx) => accountTyped(providerType, thing, ctx),
		});
	}
	// The compatible kind: its own flow (a typed key), its account's definitions (its configuration's models alone).
	serveCompatibleKind(host);
	flows.push(compatibleFlow());
	definitions.push({
		kind: CompatibleKind.name,
		definition: (thing, model, ctx) => accountDefinition(COMPATIBLE_TYPE, thing, model, ctx),
	});
	// models.json: the base reads it, the keeper keeps one provider per entry.
	self.contribute(ConfigFiles, [ModelsFile]);
	self.contribute(ModelProviderTypes, types);
	self.contribute(CredentialFlows, flows);
	self.contribute(ModelDefinitions, definitions);
});

/**
 * Loads pi-ai's built-in provider `providerType` at the first call, and answers the same provider after it; callers while it
 * loads share the load, and a failed load is forgotten, so the next call tries again (as the worker's request code).
 */
function loaderOf(providerType: ProviderTypeId): () => Promise<Provider> {
	let loaded: Promise<Provider> | undefined;
	return () => {
		if (loaded === undefined) {
			const loading = builtIn(providerType);
			loaded = loading;
			loading.catch(() => {
				if (loaded === loading) loaded = undefined;
			});
		}
		return loaded;
	};
}

/** pi-ai's built-in provider `providerType`, loaded (the kinds are declared from pi-ai's list: it has one). */
async function builtIn(providerType: ProviderTypeId): Promise<Provider> {
	const provider = await loadProvider(providerType);
	if (provider === undefined) throw new Error(`providers: pi-ai has no provider ${providerType}`);
	return provider;
}
