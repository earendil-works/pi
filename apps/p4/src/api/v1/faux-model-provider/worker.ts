// The test model provider on a session's worker: its kind registered, and its request code (`ModelProviderCode`): a
// faux provider answering each request with the script's next answer (the script in the request's environment, as
// `authorize` gives it; by the number of answers the conversation has, the last one repeating).

import { defineFacet } from "@earendil-works/p4/v1";
import {
	fauxAssistantMessage,
	fauxProvider,
	ModelProviderCode,
	type Provider,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import { FAUX_PROVIDER, FauxModelProvider, SCRIPT_ENV } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, FauxModelProvider);
	self.contribute(ModelProviderCode, [{ kind: FauxModelProvider.name, load: async () => scripted() }]);
});

/** A faux provider answering from the request's script. */
export function scripted(): Provider {
	const faux = fauxProvider({ provider: FAUX_PROVIDER });
	return {
		...faux.provider,
		streamSimple: (model, context, options) => {
			const script = JSON.parse(options?.env?.[SCRIPT_ENV] ?? '["ok"]') as string[];
			const answered = context.messages.filter(({ role }) => role === "assistant").length;
			faux.setResponses([fauxAssistantMessage(script[Math.min(answered, script.length - 1)] ?? "ok")]);
			return faux.provider.streamSimple(model, context, options);
		},
	};
}
