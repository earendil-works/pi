// Whether a choice is offered among a page's model lists (`modelOffer`, `contract.web.ts`): nothing chosen is offered
// while some provider offers a model, "none" while none does, a provider offering no model counting as none; a choice
// is offered while its provider offers its model, else "gone".

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ProviderRows } from "../contract.ts";
import { modelOffer } from "../model-offer.ts";

/** A model provider `provider` offering `models` (by id). */
function rows(provider: string, ...models: string[]): ProviderRows {
	return {
		provider: ids.thing(provider) as never,
		name: provider,
		providerName: provider,
		models: models.map((model) => ({
			model: model as never,
			name: model,
			reasoning: false,
			thinkingLevels: ["off"],
			contextWindow: 1000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		})),
	};
}

describe("a choice among the model lists", () => {
	it("is offered with nothing chosen only while some provider offers a model", () => {
		assert.equal(modelOffer([], null), "none");
		assert.equal(modelOffer([rows("empty")], null), "none", "a provider offering no model counts as none");
		assert.equal(modelOffer([rows("empty"), rows("anthropic", "opus")], null), "offered");
	});

	it("is gone once its provider no longer offers its model", () => {
		const choice = { provider: ids.thing("anthropic") as never, model: "opus" as never, thinking: "medium" } as const;
		assert.equal(modelOffer([rows("anthropic", "opus")], choice), "offered");
		assert.equal(modelOffer([rows("anthropic", "sonnet")], choice), "gone");
		assert.equal(modelOffer([], choice), "gone");
	});
});
