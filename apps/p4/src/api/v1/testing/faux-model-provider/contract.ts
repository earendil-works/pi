// A test model provider kind (`/v1/testing`'s `testModelProvider`): two faux models answering what the test scripted,
// so other plugins' tests get a session with models without a sign-in.

import { arr, editor, type JsonObject, obj, opt, plugin, str } from "@earendil-works/p4/v1";
import {
	type ModelId,
	ModelProviderV2,
	ModelProviderV3,
	ModelProviderV4,
	ModelProviderV5,
	type ProviderTypeId,
} from "@earendil-works/p4/v1/providers";

/** The maker of the test model provider's names (its plugin name, target §2 "Names"). */
export const fauxPlugin = plugin("pi.test-model-provider");

/**
 * The test model provider kind; version 2 implements `ModelProviderV3` (no live catalog: no Refresh), version 3
 * `ModelProviderV4` (its prompt cache settings a thing value), version 4 `ModelProviderV5` (its `authorize` ignores a
 * request's model and revision).
 */
export const FauxModelProvider = fauxPlugin
	.thing("faux", {
		implements: ModelProviderV2,
		version: 1,
		make: { atLeast: editor, for: "people" },
		ticks: {},
		input: obj({ script: opt(arr(str({ max: 10_000 }))) }),
	})
	.evolve((e) => e, { implements: ModelProviderV3 })
	.evolve((e) => e, { implements: ModelProviderV4 })
	.evolve((e) => e, { implements: ModelProviderV5 });

/** The pi-ai provider id of its models (made here, the test kind's own). */
export const FAUX_PROVIDER = "faux" as ProviderTypeId;

/** Its models' definitions (pi-ai's `Model`, plain JSON): one plain, one reasoning. */
export const FAUX_MODELS = ["faux-1", "faux-thinking"].map((id) => ({
	// Its models' ids, made here.
	id: id as ModelId,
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

/**
 * What starts a script's answer that is a tool call: a control character no text a test writes starts with, then
 * `call <tool> <arguments as JSON>` (`callAnswer` makes it; a plain text answer, `call me tomorrow` too, stays a text).
 */
export const CALL_PREFIX = "\u0001call ";

/** A script's answer that calls tool `tool` with `args` (a test's script, for a session's turn that uses a tool). */
export function callAnswer(tool: string, args: JsonObject): string {
	return `${CALL_PREFIX}${tool} ${JSON.stringify(args)}`;
}

/** What starts a script's answer of several tool calls in one message: `callsAnswer` makes it. */
export const CALLS_PREFIX = "\u0001calls ";

/**
 * A script's answer that makes several tool calls in one message, in order, each `{ tool, args }` (a test's script
 * for a round of calls: parallel unless a tool or the settings make it sequential).
 */
export function callsAnswer(calls: readonly { readonly tool: string; readonly args: JsonObject }[]): string {
	return `${CALLS_PREFIX}${JSON.stringify(calls)}`;
}
