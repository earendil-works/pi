// The providers plugin on a session's worker (target §6, §7): each built-in model provider kind registered
// (`thingHarness(self, Kind)`) with its request code (`ModelProviderCode`, pi-ai's built-in provider loaded at the
// first request), and the interface's one part over every held model provider whatever its kind: a provider per held
// model provider with Use whose kind has request code (`held-provider.ts`), the models in use and their definitions
// (`models-in-use.ts`), the interface's namespace with its models tool (`tools.ts`), and `ready`; and the mentions of
// models and thinking levels (`model-expansion.ts`).

import { contribute, defineFacet, type Provider } from "@earendil-works/p4/v1";
import { loadProvider } from "@earendil-works/p4/v1/worker";
import { SessionSettings, thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1, type ProviderTypeId } from "./contract.ts";
import { ModelProviderCode, type ModelProviderRequests } from "./contract.worker.ts";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "./kinds.ts";
import { modelMentionWorker } from "./model-expansion.ts";
import { ModelsInUse } from "./models-in-use.ts";
import { providersPlugin } from "./plugin.ts";
import { firstByKey } from "./registries.ts";
import { modelsTool } from "./tools.ts";

export default defineFacet((host, self) => {
	host.serve(ModelProviderCode, { compose: firstByKey((entry: ModelProviderRequests) => entry.kind) });
	for (const Kind of BUILT_IN_MODEL_PROVIDERS) thingHarness(self, Kind);
	modelMentionWorker(self);
	self.contribute(
		ModelProviderCode,
		BUILT_IN_MODEL_PROVIDERS.map((Kind, at) => ({
			kind: Kind.name,
			load: () => builtIn(providerTypeOf(BUILT_IN_PROVIDERS[at]!)),
		})),
	);
	contribute(host, providersPlugin.id("worker"), (object) => {
		const code = object.registry(ModelProviderCode);
		// The models chosen: the registry the harness follows (base-internal; the sessions plugin contributes it).
		const settings = object.registry(SessionSettings);
		const inUse = new ModelsInUse(
			() => settings.value,
			(kind) => code.value.get(kind)?.value,
		);
		object.on(settings, () => inUse.sync());
		// One tool object for every give: an unchanged give installs nothing again.
		const tools = [modelsTool(inUse)];
		thingHarness(object, ModelProviderV1, (things, objects) => {
			const usable = things.filter((held) => held.granted.has("use") && code.value.has(held.kind));
			inUse.keep(usable);
			return {
				description: "The models this session's agents may use, with each one's provider and id.",
				tools,
				providers: usable.map((held) => inUse.provider(held)),
				again: (refresh) => inUse.listen(refresh),
				effect: async (_h, context) => inUse.attach(objects, context),
				ready: (context) => inUse.ready(usable, context),
			};
		});
	});
});

/** pi-ai's built-in provider `providerType`, loaded (the kinds are declared from pi-ai's list: it has one). */
async function builtIn(providerType: ProviderTypeId): Promise<Provider> {
	const provider = await loadProvider(providerType);
	if (provider === undefined) throw new Error(`providers: pi-ai has no provider ${providerType}`);
	return provider;
}
