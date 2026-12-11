// Usage an extension records with pi.appendUsage() must count in the session's totals. appendUsage only
// writes the entry; the counting happens in the stats and breakdown code, which must not filter by `kind`.
import type { Usage } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "../../src/core/extensions/types.ts";
import { getUsageCostBreakdown } from "../../src/core/usage-totals.ts";
import { createHarness, type Harness } from "./harness.ts";

const subagentUsage: Usage = {
	input: 10,
	output: 20,
	cacheRead: 30,
	cacheWrite: 40,
	totalTokens: 100,
	cost: { input: 0.1, output: 0.2, cacheRead: 0.3, cacheWrite: 0.4, total: 1 },
};

describe("pi.appendUsage", () => {
	const harnesses: Harness[] = [];

	afterEach(() => {
		while (harnesses.length > 0) harnesses.pop()?.cleanup();
	});

	it("counts extension usage of any kind in session stats and the per-model breakdown", async () => {
		let api: ExtensionAPI | undefined;
		const harness = await createHarness({
			extensionFactories: [
				(pi) => {
					api = pi;
				},
			],
		});
		harnesses.push(harness);

		await harness.session.prompt("one");
		const before = harness.session.getSessionStats();
		api?.appendUsage({
			kind: "subagent",
			provider: "subagent-provider",
			model: "subagent-model",
			usage: subagentUsage,
		});
		const after = harness.session.getSessionStats();

		expect(after.tokens.input).toBe(before.tokens.input + subagentUsage.input);
		expect(after.tokens.output).toBe(before.tokens.output + subagentUsage.output);
		expect(after.cost).toBeCloseTo(before.cost + subagentUsage.cost.total);
		expect(getUsageCostBreakdown(harness.sessionManager.getEntries())).toContainEqual({
			key: "subagent-provider/subagent-model",
			cost: 1,
			tokens: 100,
		});
	});
});
