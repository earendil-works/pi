// The model a new session uses while Session defaults name none (`first-offered.ts`, in the providers' page contract): the
// first model of the last provider offering any, at the medium level; none while nothing is offered or not known yet.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelId, ModelInfo, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { firstOffered } from "../first-offered.ts";

/** One model, named after its id. */
const model = (name: string): ModelInfo => ({
	model: name as ModelId,
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** A provider's rows with `models`. */
const rows = (provider: string, models: readonly string[]): ProviderRows => ({
	provider: provider as ProviderId,
	name: provider,
	providerName: provider,
	models: models.map(model),
});

describe("the model shown while Session defaults name none", () => {
	it("is the first model of the last provider offering any, at the medium level", () => {
		const offered = [rows("radius", ["r1", "r2"]), rows("openrouter", ["o1"]), rows("empty", [])];
		assert.deepEqual(firstOffered(offered), { provider: "openrouter", model: "o1", thinking: "medium" });
	});

	it("is none while nothing is offered or the list is not known yet", () => {
		assert.equal(firstOffered([rows("empty", [])]), null);
		assert.equal(firstOffered([]), null);
		assert.equal(firstOffered(undefined), null);
	});
});
