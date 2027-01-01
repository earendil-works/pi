// The providers plugin's `ProviderTexts` for a server test's host that runs without that plugin: its real function.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ProviderTexts } from "@earendil-works/pi-roam/v1/server/providers";
import { redactedAnswer } from "../src/api/v1/testing/provider-texts.ts";

/** Serves `ProviderTexts` alone, as the providers plugin's server facet does. */
export const PROVIDER_TEXTS = {
	name: "test-provider-texts",
	facet: defineFacet((host) => {
		host.serve(ProviderTexts, { compose: () => ({ redacted: ({ text, secret }) => redactedAnswer(text, secret) }) });
	}),
};
