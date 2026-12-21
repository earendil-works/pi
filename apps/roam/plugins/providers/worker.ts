// The providers plugin on a session's worker (target §6, §7).
// The interface has one part over every held model provider whatever its kind, a provider only for one held with Use;
// pi-ai's built-in provider is loaded at the first request.
// Prompt cache warming (`cache-warming.ts`) is the part's Durable hooks (`beforeRequest`, `afterResponse`,
// `beforeCompact`), and each held provider asks it whether a refresh may still be dispatched; a conversation being
// warmed keeps the worker alive, and its run ends at once when its provider stops warming or loses Use, or the harness
// closes.
// The session's image and classifier models go to other plugins' tools through `TypedModels`, over the same models in
// use: one fetched for a call is listed by its held provider, so the harness's `Models` calls it.

import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	type KindName,
	type Provider,
	reportError,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { createModels, loadProvider, WorkerBusy } from "@earendil-works/pi-roam/v1/worker";
import {
	type InterfaceHeld,
	lazyKindHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CacheWarming } from "./cache-warming.ts";
import { CompatibleStreams, compatibleProvider } from "./compatible-requests.ts";
import { builtInKindOf, CompatibleKind, ModelProviderV5, type ProviderId, type ProviderTypeId } from "./contract.ts";
import { ModelProviderCode, type ModelProviderRequests, TypedModels } from "./contract.worker.ts";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "./kinds.ts";
import { modelMentionWorker } from "./model-expansion.ts";
import { ModelsInUse } from "./models-in-use.ts";
import { providersPlugin } from "./plugin.ts";
import { firstByKey } from "./registries.ts";
import { configTools, modelsTool } from "./tools.ts";
import { typedModelAccess } from "./typed-models.ts";

export default defineFacet((host, self) => {
	host.serve(ModelProviderCode, { compose: firstByKey((entry: ModelProviderRequests) => entry.kind) });
	// The worker's own contribution is the one.
	host.serve(TypedModels, { compose: (table) => table[0]?.value });
	// Each built-in kind made when a thing of it is first held: making the 44 (9 versions each) took about 20 ms of every
	// worker's start.
	for (const { providerType } of BUILT_IN_PROVIDERS) {
		lazyKindHarness(self, providersPlugin.id(providerType) as KindName, () => builtInKindOf(providerType)!);
	}
	thingHarness(self, CompatibleKind);
	modelMentionWorker(self);
	self.contribute(ModelProviderCode, [
		...BUILT_IN_PROVIDERS.map((provider) => ({
			kind: providersPlugin.id(provider.providerType) as KindName,
			load: () => builtIn(providerTypeOf(provider)),
		})),
		// A compatible endpoint's requests go through the code of their model's API, each made at its first request.
		{ kind: CompatibleKind.name, load: async () => compatibleProvider(new CompatibleStreams()) },
	]);
	contribute(host, providersPlugin.id("worker"), (object) => {
		const code = object.registry(ModelProviderCode);
		// The models chosen: the harness's registry, which the sessions plugin contributes.
		const settings = object.registry(SessionSettings);
		const harness = object.registry(SessionHarness);
		const warmed = object.writable(0);
		object.contribute(WorkerBusy, warmed);
		/** The model providers given last with Use. */
		let usable: readonly InterfaceHeld<typeof ModelProviderV5>[] = [];
		/** Their providers, as the harness's `Models` has them, for warming's refreshes: renewed at each give. */
		let refreshes = createModels();
		const warming = new CacheWarming({
			warm: (provider) => usable.find(({ thing }) => thing === provider)?.ref.promptCache.value.warm === true,
			harness: () => (harness.value?.closing === false ? harness.value.durable : undefined),
			models: () => refreshes,
			busy: (delta) => warmed.set(warmed.value + delta),
		});
		object.open(
			async () => warming,
			() => warming.close(),
		);
		const inUse = new ModelsInUse(
			() => settings.value,
			(kind) => code.value.get(kind)?.value,
			warming,
		);
		object.on(settings, () => inUse.sync());
		object.contribute(TypedModels, typedModelAccess(inUse));
		// One tool object for every give: an unchanged give installs nothing again.
		/** The kinds of the model providers the agents hold now, by thing (the configuration tools' only lookup). */
		let heldKinds = new Map<ProviderId, KindName>();
		const tools = [modelsTool(inUse), ...configTools((provider) => heldKinds.get(provider))];
		// The harness closing or replaced ends the runs it answered.
		object.on(harness, () => warming.reconcile());
		thingHarness(object, ModelProviderV5, (things, objects) => {
			heldKinds = new Map(things.map(({ thing, kind }) => [thing, kind]));
			usable = things.filter((held) => held.granted.has("use") && code.value.has(held.kind));
			inUse.keep(usable);
			const providers = usable.map((held) => inUse.provider(held));
			refreshes = createModels();
			for (const provider of providers) refreshes.setProvider(provider);
			// A provider no longer held with Use ends its runs.
			warming.reconcile();
			return {
				description:
					"The models this session's agents may use, with each one's provider and id; a model provider's " +
					"configuration (`config`, `configure`: Admin).",
				tools,
				hooks: warming.hooks,
				providers,
				again: (refresh) => {
					const stop = inUse.listen(refresh);
					// "Keep cache warm" turned off ends the provider's runs at once, not at their next refresh.
					const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
					const follow = async ({ ref }: InterfaceHeld<typeof ModelProviderV5>) => {
						const watch = await ref.promptCache.watch(context);
						// A watch made as this give was replaced is stopped already: nothing to follow.
						if (context.abortSignal?.aborted === true) return;
						watch.start(async () => warming.reconcile());
					};
					for (const held of usable) {
						follow(held).catch((error: unknown) => {
							// Cancelled with this give, or its thing's hold ended meanwhile: nothing to follow.
							if (context.abortSignal?.aborted !== true && held.ref.state.value.kind === "live")
								reportError(
									"providers: following a model provider's prompt cache settings",
									error,
									BACKGROUND_CONTEXT,
								);
						});
					}
					return () => {
						stop();
						cancel();
					};
				},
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
