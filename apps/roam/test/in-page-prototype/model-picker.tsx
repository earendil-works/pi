// The model picker over the session's models (`model-picker.tsx` with `useSessionModels`) on the real server's model
// providers: a model list open while a provider joins keeps its rows and stays open while the new one's models are held
// back at the link, then shows them; a phone's row opens the model search in a drawer; the thinking levels are the
// model's own, picked once.
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { closePage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RowList } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { createRef, type RefObject, useState } from "react";
import type { ModelId, ModelInfo, ProviderId } from "../../plugins/providers/contract.ts";
import { type ModelPickerHandle, useSessionModels } from "../../plugins/providers/contract.web.ts";
import { ModelPickerView } from "../../plugins/providers/model-picker.tsx";
import { modelProvider } from "./world.node.ts";

const at = (selector: string) => {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, `${selector} drawn`);
	return found;
};

const model = (name: string): ModelInfo => ({
	model: name as ModelId,
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** The picker over the models offered at `workspace`. */
function Picker({
	workspace,
	handle,
}: {
	readonly workspace: WorkspaceId;
	readonly handle: RefObject<ModelPickerHandle | null>;
}) {
	const models = useSessionModels(workspace, "new");
	const [value, setValue] = useState<ModelChoice | null>(null);
	return (
		<ModelPickerView
			models={models.kind === "ready" ? models.rows : undefined}
			onChange={setValue}
			ref={handle}
			value={value}
		/>
	);
}

const shownRows = () => document.querySelectorAll("[data-providers-model]").length;

describe("the model picker", () => {
	afterEach(() => closePage());

	it("stays open while a provider joining loads, its rows as they were, then shows the new ones", async () => {
		const page = await componentPage({ as: "owner" });
		await modelProvider(page.team, page.person, "Alpha");
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} workspace={page.team} />);
		await waitFor(() => assert.ok(handle.current !== null));
		handle.current!.open();
		await waitFor(() => assert.notEqual(shownRows(), 0));
		const alone = shownRows();
		page.rendered("ModelRow");
		// The next provider's models wait at the link.
		page.frames.gate("pi.providers.model-provider-models");
		await modelProvider(page.team, page.person, "Beta");
		await waitFor(() => assert.ok(page.frames.held().length > 0, "its models asked for"));
		assert.equal(shownRows(), alone, "the list as it was");
		page.frames.release();
		await waitFor(() => assert.equal(shownRows(), 2 * alone));
		assert.equal(page.rendered("ModelRow").length, alone, "only the new provider's rows rendered");
		assert.deepEqual(page.errors, []);
	});

	it("opens a phone row's model search in a drawer, a reselect writing nothing", async () => {
		const page = await componentPage({ builtIns: ["things"], viewport: PHONE });
		const models = [{ ...model("first"), reasoning: true, thinkingLevels: [...THINKING_LEVELS] }, model("other")];
		const provider = "p-a" as ProviderId;
		const value: ModelChoice = { provider, model: models[0]!.model, thinking: "high" };
		const picks: (ModelChoice | null)[] = [];
		page.render(
			<RowList>
				<ModelPickerView
					variant="rows"
					models={[{ provider, name: "Personal", providerName: "Test", models }]}
					onChange={(next) => picks.push(next)}
					value={value}
					onNone={() => picks.push(null)}
				/>
			</RowList>,
		);
		const open = async () => {
			await waitFor(() => at("[data-providers-model-trigger]"));
			await page.user.click(at("[data-providers-model-trigger]"));
			return page.screen.findByPlaceholderText<HTMLInputElement>("Search models");
		};
		const search = await open();
		assert.ok(
			search.closest("[data-things-row-sheet]")?.querySelector("[data-things-drawer-handle]"),
			"the standard bottom drawer",
		);
		await page.user.type(search, "missing");
		await page.screen.findByText("No models found.");
		await page.setViewport(DESKTOP);
		await waitFor(() => assert.ok(document.querySelector("[data-things-row-sheet] [data-sheet-close]")));
		assert.equal(
			(await page.screen.findByPlaceholderText<HTMLInputElement>("Search models")).value,
			"missing",
			"rotating keeps the query",
		);
		await page.setViewport(PHONE);
		await waitFor(() => assert.ok(document.querySelector("[data-things-row-sheet] [data-things-drawer-handle]")));
		await page.user.clear(await page.screen.findByPlaceholderText("Search models"));
		await waitFor(() => at('[data-providers-model="first"]'));
		await page.user.click(at('[data-providers-model="first"]'));
		await waitFor(() => assert.ok(!document.querySelector("[data-providers-models]")));
		assert.deepEqual(picks, [], "no write on reselect");
		await open();
		await page.user.click(at('[data-providers-model="other"]'));
		assert.deepEqual(picks, [{ ...value, model: "other" }]);
		assert.deepEqual(page.errors, []);
	});

	for (const variant of ["field", "ghost", "rows"] as const)
		it(`shows the model's own thinking levels, the one it runs at checked (${variant})`, async () => {
			const page = await componentPage({ builtIns: ["things"] });
			const sparse: ModelInfo = { ...model("flash"), reasoning: true, thinkingLevels: ["low", "high", "max"] };
			const provider = "p-a" as ProviderId;
			const picks: ModelChoice[] = [];
			function Held() {
				const [value, setValue] = useState<ModelChoice>({ provider, model: sparse.model, thinking: "medium" });
				return (
					<ModelPickerView
						models={[{ provider, name: "Test", providerName: "Test", models: [sparse] }]}
						onChange={(next) => {
							picks.push(next);
							setValue(next);
						}}
						value={value}
						variant={variant}
					/>
				);
			}
			page.render(
				<RowList>
					<Held />
				</RowList>,
			);
			const trigger = "[data-providers-thinking]";
			const levels = () =>
				[
					...document.querySelectorAll<HTMLElement>("[data-providers-levels][data-open] [data-providers-level]"),
				].map((row) => row.dataset.providersLevel);
			await waitFor(() => assert.equal(at(trigger).textContent?.includes("high"), true, "medium runs at high"));
			await page.user.click(at(trigger));
			await waitFor(() => assert.deepEqual(levels(), ["low", "high", "max"]));
			await page.user.click(at('[data-providers-levels][data-open] [data-providers-level="max"]'));
			await waitFor(() => assert.equal(picks.length, 1));
			assert.deepEqual(picks, [{ provider, model: sparse.model, thinking: "max" }]);
			assert.deepEqual(page.errors, []);
		});
});
