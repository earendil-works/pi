// The cached provider probe on a session's worker: both kinds registered, each answering with the test model
// provider's scripted faux provider (the script in the request's auth), and the probe listing the requests it got.

import { allow, constant, defineFacet, deny, type Provider } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { scripted } from "../../../src/api/v1/testing/faux-model-provider/worker.ts";
import { CachedProvider, type CachedRequest, CachedRequests, OldProvider } from "./contract.ts";

export default defineFacet((host, self) => {
	/** The requests the models got on this worker, in order. */
	const requests: CachedRequest[] = [];
	thingHarness(self, CachedProvider);
	thingHarness(self, OldProvider);
	self.contribute(
		ModelProviderCode,
		[CachedProvider, OldProvider].map((Kind) => ({ kind: Kind.name, load: async () => recording(requests) })),
	);
	host.serve(CachedRequests, () => ({ requests: async () => requests }), {
		admit: (_params, principal) =>
			constant(principal.kind === "server" ? allow({}) : deny("cached provider probe: the server only")),
	});
});

/** The scripted faux provider, each request it gets told to `requests`. */
function recording(requests: CachedRequest[]): Provider {
	const provider = scripted();
	return {
		...provider,
		streamSimple: (model, context, options) => {
			const first = context.messages.find(({ role }) => role === "user");
			const text =
				first === undefined
					? ""
					: typeof first.content === "string"
						? first.content
						: first.content.map((part) => (part.type === "text" ? part.text : "")).join("");
			requests.push({ maxTokens: options?.maxTokens, first: text });
			return provider.streamSimple(model, context, options);
		},
	};
}
