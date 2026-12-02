// A test model provider kind (`/v1/testing`'s `testModelProvider`, D331 Q5): a kind implementing the model provider
// interface whose models are two faux ones and whose requests answer what the test scripted, so other plugins' tests
// get a session with models without a sign-in. Its make input is the script (each request's answer, in turn; the last
// one repeats); its data is its own store's (`server.ts`).

import { arr, defineThing, ModelProviderV1, obj, opt, str } from "@earendil-works/p4/v1";

/** The test model provider kind. */
export const FauxModelProvider = defineThing("test-models.faux", {
	implements: ModelProviderV1,
	version: 1,
	makers: "people",
	ticks: {},
	input: obj({ script: opt(arr(str({ max: 10_000 }))) }),
});

/** The pi-ai provider id of its models. */
export const FAUX_PROVIDER = "faux";

/** Its models' definitions (pi-ai's `Model`, plain JSON): one plain, one reasoning. */
export const FAUX_MODELS = ["faux-1", "faux-thinking"].map((id) => ({
	id,
	name: id,
	api: "faux",
	provider: FAUX_PROVIDER,
	baseUrl: "http://localhost:0",
	reasoning: id === "faux-thinking",
	input: ["text", "image"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
	maxTokens: 16_384,
}));

/** The environment value a request's auth carries the script in (JSON: the answers, in turn). */
export const SCRIPT_ENV = "FAUX_SCRIPT";
