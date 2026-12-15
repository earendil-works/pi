// The cached provider probe on a session's worker: both kinds registered, each with a faux provider answering "ok".

import { defineFacet, type Provider } from "@earendil-works/p4/v1";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/p4/v1/worker";
import { thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/p4/v1/worker/providers";
import { CACHED_MODEL, CACHED_PROVIDER, CachedProvider, OldProvider } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, CachedProvider);
	thingHarness(self, OldProvider);
	self.contribute(
		ModelProviderCode,
		[CachedProvider, OldProvider].map((Kind) => ({
			kind: Kind.name,
			load: async () => answeringOk(),
		})),
	);
});

/** A faux provider answering every request "ok". */
function answeringOk(): Provider {
	const faux = fauxProvider({ provider: CACHED_PROVIDER, models: [{ id: CACHED_MODEL.id }] });
	return {
		...faux.provider,
		streamSimple: (model, context, options) => {
			faux.setResponses([fauxAssistantMessage("ok")]);
			return faux.provider.streamSimple(model, context, options);
		},
	};
}
