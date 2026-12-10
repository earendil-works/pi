import { setKeybindings } from "@earendil-works/pi-tui";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { KeybindingsManager } from "../src/core/keybindings.ts";
import { ScopedModelsSelectorComponent } from "../src/modes/interactive/components/scoped-models-selector.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";
import { stripAnsi } from "../src/utils/ansi.ts";
import { createHarness, type Harness } from "./suite/harness.ts";

interface ModelState {
	id: string;
	name: string;
	enabled: boolean;
	rank?: number;
	label?: string;
}

function getMarkerStates(selector: ScopedModelsSelectorComponent, models: ModelState[]): boolean[] {
	const lines = stripAnsi(selector.render(120).join("\n")).split("\n");
	return models.map((model) => {
		const line = lines.find((candidate) => candidate.includes(`${model.id} [`));
		if (!line) throw new Error(`Expected rendered row for ${model.id}`);
		return line.slice(2).startsWith("✓ ");
	});
}

describe("scoped models selector", () => {
	let harness: Harness | undefined;

	beforeAll(() => {
		initTheme("dark");
	});

	beforeEach(() => {
		setKeybindings(new KeybindingsManager());
	});

	afterEach(() => {
		harness?.cleanup();
		harness = undefined;
	});

	async function createSelector(models: ModelState[]) {
		harness = await createHarness({ models });
		const provider = harness.models[0].provider;
		const selector = new ScopedModelsSelectorComponent(
			{
				allModels: [...harness.models],
				enabledModelIds: models.filter((model) => model.enabled).map((model) => `${provider}/${model.id}`),
			},
			{
				onChange: (enabledModelIds) => {
					for (const model of models) {
						model.enabled = enabledModelIds === null || enabledModelIds.includes(`${provider}/${model.id}`);
					}
				},
				onPersist: () => {},
				onCancel: () => {},
			},
		);
		return selector;
	}

	// #5916
	it("shows model names that differ from the ID", async () => {
		const selector = await createSelector([
			{ id: "model-a", name: "Model A", enabled: true },
			{ id: "model-b", name: "Renamed B", enabled: true },
		]);
		const provider = harness!.models[0].provider;

		const rows = stripAnsi(selector.render(120).join("\n"))
			.split("\n")
			.map((line) => line.slice(4).trimEnd());
		expect(rows).toContain(`model-a [${provider}]`);
		expect(rows).toContain(`model-b (Renamed B) [${provider}]`);
	});

	it("marks every model after enabling all", async () => {
		const models = [
			{ id: "model-a", name: "Model A", enabled: true },
			{ id: "model-b", name: "Model B", enabled: false },
			{ id: "model-c", name: "Model C", enabled: false },
		];
		const selector = await createSelector(models);

		selector.handleInput("\x01");

		expect(models.map((model) => model.enabled)).toEqual([true, true, true]);
		expect(getMarkerStates(selector, models)).toEqual([true, true, true]);
		expect(stripAnsi(selector.render(120).join("\n"))).toContain("all enabled");
	});

	it("disables only the selected model after enabling all", async () => {
		const models = [
			{ id: "model-a", name: "Model A", enabled: true },
			{ id: "model-b", name: "Model B", enabled: false },
			{ id: "model-c", name: "Model C", enabled: false },
		];
		const selector = await createSelector(models);

		selector.handleInput("\x01");
		selector.handleInput("\r");

		expect(models.map((model) => model.enabled)).toEqual([false, true, true]);
		expect(getMarkerStates(selector, models)).toEqual([false, true, true]);
	});

	it("enables only the selected model after clearing all", async () => {
		const models = [
			{ id: "model-a", name: "Model A", enabled: true },
			{ id: "model-b", name: "Model B", enabled: true },
			{ id: "model-c", name: "Model C", enabled: true },
		];
		const selector = await createSelector(models);

		selector.handleInput("\x18");
		expect(models.map((model) => model.enabled)).toEqual([false, false, false]);
		expect(getMarkerStates(selector, models)).toEqual([false, false, false]);

		selector.handleInput("\r");
		expect(models.map((model) => model.enabled)).toEqual([true, false, false]);
		expect(getMarkerStates(selector, models)).toEqual([true, false, false]);
	});

	it("restores the all-enabled state after re-enabling the last disabled model", async () => {
		const models = [
			{ id: "model-a", name: "Model A", enabled: true },
			{ id: "model-b", name: "Model B", enabled: false },
			{ id: "model-c", name: "Model C", enabled: false },
		];
		const selector = await createSelector(models);

		selector.handleInput("\x01"); // enable all -> null
		selector.handleInput("\r"); // disable model-a; enabled models re-sort first: [b, c, a]
		selector.handleInput("\x1b[B");
		selector.handleInput("\x1b[B"); // move selection back to model-a
		selector.handleInput("\r"); // re-enable model-a

		expect(models.map((model) => model.enabled)).toEqual([true, true, true]);
		expect(getMarkerStates(selector, models)).toEqual([true, true, true]);
		expect(stripAnsi(selector.render(120).join("\n"))).toContain("all enabled");
	});

	it("shows model labels and orders search matches by rank", async () => {
		const selector = await createSelector([
			{ id: "z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M", name: "", enabled: true, rank: 3, label: "draft" },
			{ id: "unsloth/Qwen3.8-27B-GGUF:Q4_K_M", name: "", enabled: true, rank: 2, label: "same repo" },
		]);
		const provider = harness!.models[0].provider;

		// By score alone, the draft's earlier "qwen" wins.
		for (const char of "qwen") selector.handleInput(char);

		const rows = stripAnsi(selector.render(120).join("\n"))
			.split("\n")
			.filter((line) => line.includes(`[${provider}]`))
			.map((line) => line.slice(4).trimEnd());
		expect(rows).toEqual([
			`unsloth/Qwen3.8-27B-GGUF:Q4_K_M · same repo [${provider}]`,
			`z-lab/Qwen3.8-27B-DFlash2-GGUF:Q4_K_M · draft [${provider}]`,
		]);
	});

	// Regression test for #12245: the /login fix applied to /scoped-models.
	it("selects the best match after typing a query, even after scrolling", async () => {
		const models = [
			{ id: "gpt-4o", name: "GPT-4o", enabled: true },
			{ id: "gpt-4o-mini", name: "GPT-4o mini", enabled: true },
			{ id: "claude", name: "Claude", enabled: true },
			{ id: "gemini", name: "Gemini", enabled: true },
		];
		const selector = await createSelector(models);

		for (let i = 0; i < 3; i++) selector.handleInput("\x1b[B");
		for (const char of "gpt-4o") selector.handleInput(char);
		selector.handleInput("\r");

		expect(models.map((model) => model.enabled)).toEqual([false, true, true, true]);
	});

	it("keeps the selection when a cursor key leaves the query unchanged", async () => {
		const models = [
			{ id: "gpt-4o", name: "GPT-4o", enabled: true },
			{ id: "gpt-4o-mini", name: "GPT-4o mini", enabled: true },
			{ id: "claude", name: "Claude", enabled: true },
		];
		const selector = await createSelector(models);

		for (const char of "gpt") selector.handleInput(char);
		selector.handleInput("\x1b[B");
		selector.handleInput("\x1b[D"); // Left
		selector.handleInput("\r");

		expect(models.map((model) => model.enabled)).toEqual([true, false, true]);
	});
});
