// The thinking levels the picker and the menu show (`thinking-levels.ts`): a model's own, every one for a model not
// offered; the level a choice runs at, held to pi-ai's `clampThinkingLevel` for every set of levels a model can have.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Api, Model } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { clampThinkingLevel } from "@earendil-works/pi-roam/v1/server";
import type { ProviderId } from "../contract.ts";
import { modelInfo } from "../model-definitions.ts";
import { levelRunAt, offeredLevels, shownChoice } from "../thinking-levels.ts";

/** A reasoning model with exactly the levels whose bit is set in `mask`. */
function modelWith(mask: number): Model<Api> {
	return {
		id: "m",
		name: "M",
		api: "openai-completions",
		provider: "test",
		baseUrl: "https://example.com",
		reasoning: true,
		thinkingLevelMap: Object.fromEntries(
			THINKING_LEVELS.map((level, at) => [level, (mask & (1 << at)) === 0 ? null : level]),
		),
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 1000,
		maxTokens: 100,
	};
}

describe("the thinking levels shown", () => {
	// #13464
	it("show a level as pi-ai runs it, for every set of levels", () => {
		for (let mask = 0; mask < 1 << THINKING_LEVELS.length; mask++) {
			const model = modelWith(mask);
			const chosen = { providerLabel: "Test", model: modelInfo(model) };
			for (const level of THINKING_LEVELS)
				assert.equal(
					levelRunAt(level, chosen),
					clampThinkingLevel(model, level),
					`${level} of ${offeredLevels(chosen).join(", ")}`,
				);
		}
	});

	it("name a choice by its model and the level it runs at; by its id and own level while the models load or not offered", () => {
		const model = { ...modelInfo(modelWith(0)), thinkingLevels: ["low" as const, "high" as const] };
		// The test's own provider's id.
		const provider = "p" as ProviderId;
		const choice = { provider, model: model.model, thinking: "medium" as const };
		const rows = [{ provider, name: "Test", providerName: "Test", models: [model] }];
		assert.deepEqual(shownChoice(undefined, choice), { name: "m", thinking: "medium" });
		assert.deepEqual(shownChoice([], choice), { name: "m", thinking: "medium" });
		assert.deepEqual(shownChoice(rows, choice), { name: "M", thinking: "high" });
	});

	it("are every level for a model not offered", () => {
		assert.deepEqual(offeredLevels(undefined), THINKING_LEVELS);
	});
});
