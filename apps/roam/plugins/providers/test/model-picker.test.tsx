// The model picker (`model-picker.tsx`) in a page of its own: on the real server's model providers (`useSessionModels`), a
// list open while a provider joins keeps its rows and stays open while the new one's models are held back at the link,
// then shows them; with models of the test's own, a phone's row opens the model search in a drawer, Thinking a dropdown
// in place; the thinking levels are the model's own, the one it runs at shown and checked, picked once. The other cases:
// `model-picker.stand-ins.test.tsx`.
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
import { modelProvider } from "../../../test/component-world.node.ts";
import type { ModelId, ModelInfo, ProviderId } from "../contract.ts";
import { type ModelPickerHandle, useSessionModels } from "../contract.web.ts";
import { ModelPickerView } from "../model-picker.tsx";

const alpha = "p-a" as ProviderId;

/** The element `selector` finds, once it is drawn. */
const drawn = (selector: string): Promise<HTMLElement> =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} drawn`);
		return found;
	});
const gone = (selector: string, message = `${selector} gone`) =>
	waitFor(() => assert.ok(document.querySelector(selector) === null, message));

/** The high level in the open list: a closed one's rows stay in the document. */
const OPEN_HIGH = '[data-providers-levels][data-open] [data-providers-level="high"]';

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

	it("opens a phone row's model search in a drawer, keeping Thinking in place", async () => {
		const page = await componentPage({ builtIns: ["things"], viewport: PHONE });
		const models: ModelInfo[] = [
			{ ...model("first"), reasoning: true, thinkingLevels: [...THINKING_LEVELS] },
			model("other"),
		];
		const providers = [{ provider: alpha, name: "Personal", providerName: "Test", models }];
		const value: ModelChoice = { provider: alpha, model: models[0]!.model, thinking: "high" };
		const picks: (ModelChoice | null)[] = [];
		const draw = (edit: boolean) =>
			page.render(
				<RowList>
					<ModelPickerView
						variant="rows"
						models={providers}
						onChange={edit ? (next) => picks.push(next) : undefined}
						value={value}
						onNone={() => picks.push(null)}
					/>
				</RowList>,
			);
		draw(true);
		const open = async () => {
			await page.user.click(await drawn("[data-providers-model-trigger]"));
			return page.screen.findByPlaceholderText<HTMLInputElement>("Search models");
		};
		await page.screen.findByRole("button", { name: /Model.*first/ });
		const search = await open();
		assert.ok(
			search.closest("[data-things-row-sheet]")?.querySelector("[data-things-drawer-handle]"),
			"the phone model list uses the standard bottom drawer",
		);
		const dialog = page.screen.getByRole("dialog", { name: "Model" });
		assert.equal(
			dialog.querySelector("[data-providers-name]")?.textContent,
			"first",
			"the row header names the current model",
		);
		await page.user.type(search, "missing");
		await page.screen.findByText("No models found.");
		await page.setViewport(DESKTOP);
		await drawn("[data-things-row-sheet] [data-sheet-close]");
		assert.equal(
			(await page.screen.findByPlaceholderText<HTMLInputElement>("Search models")).value,
			"missing",
			"rotating keeps the query",
		);
		await page.setViewport(PHONE);
		await drawn("[data-things-row-sheet] [data-things-drawer-handle]");
		await page.user.clear(await page.screen.findByPlaceholderText("Search models"));
		await page.user.click(await drawn('[data-providers-model="first"]'));
		await gone("[data-providers-models]");
		assert.deepEqual(picks, [], "no write on reselect");
		await open();
		await page.user.click(await drawn('[data-providers-model="other"]'));
		assert.deepEqual(picks, [{ ...value, model: "other" }]);
		await gone("[data-providers-models]");
		await open();
		await page.user.click(await drawn("[data-providers-no-model]"));
		assert.deepEqual(picks, [{ ...value, model: "other" }, null]);
		await gone("[data-providers-models]");
		await page.user.click(await drawn("[data-providers-thinking]"));
		await drawn(OPEN_HIGH);
		assert.ok(!document.querySelector("[data-things-row-sheet]"), "a fixed list stays a dropdown");
		await page.user.keyboard("{Escape}");
		await gone("[data-providers-levels][data-open]");
		await open();
		draw(false);
		await gone("[data-things-row-sheet]", "permission loss ends the drawer");
		draw(true);
		await page.screen.findByRole("button", { name: /Model.*first/ });
		assert.ok(!document.querySelector("[data-things-row-sheet]"));
		await page.setViewport(DESKTOP);
		await drawn('[data-providers-model-trigger][role="combobox"]');
		assert.ok(!(await open()).closest("[data-things-row-sheet]"), "desktop search is anchored");
		await page.setViewport(PHONE);
		await gone("[data-providers-models]");
		assert.deepEqual(page.errors, []);
	});
});

// #13464: a model with DeepSeek V4.1 Flash's levels on OpenCode Go.
describe("the picker's thinking levels", () => {
	const sparse: ModelInfo = { ...model("flash"), reasoning: true, thinkingLevels: ["low", "high", "max"] };
	const rows = [{ provider: alpha, name: "Test", providerName: "Test", models: [sparse] }];
	const onSparse: ModelChoice = { provider: alpha, model: sparse.model, thinking: "medium" };
	const TRIGGER = "[data-providers-thinking]";
	/** The open list's levels, and the one checked. */
	const levels = () =>
		[...document.querySelectorAll<HTMLElement>("[data-providers-levels][data-open] [data-providers-level]")].map(
			(row) => row.dataset.providersLevel,
		);
	const checked = () => document.querySelector<HTMLElement>('[data-providers-level][aria-selected="true"]');

	for (const variant of ["field", "ghost", "rows"] as const)
		it(`are the model's own, the one it runs at shown and checked, and showing it writes nothing (${variant})`, async () => {
			const page = await componentPage({ builtIns: ["things"] });
			const picks: ModelChoice[] = [];
			function Held() {
				const [value, setValue] = useState(onSparse);
				const change = (next: ModelChoice) => {
					picks.push(next);
					setValue(next);
				};
				return <ModelPickerView models={rows} onChange={change} value={value} variant={variant} />;
			}
			page.render(
				<RowList>
					<Held />
				</RowList>,
			);
			assert.equal((await drawn(TRIGGER)).textContent, "high", "medium runs at high");
			await page.user.click(await drawn(TRIGGER));
			await waitFor(() => assert.notEqual(levels().length, 0));
			assert.deepEqual(levels(), ["low", "high", "max"]);
			assert.equal(checked()?.dataset.providersLevel, "high");
			await page.user.click(await drawn(OPEN_HIGH));
			await waitFor(() => assert.equal(document.querySelector(TRIGGER)?.getAttribute("aria-expanded"), "false"));
			assert.deepEqual(picks, [], "neither shown nor picked again");
			await page.user.click(await drawn(TRIGGER));
			await waitFor(() => assert.notEqual(levels().length, 0));
			assert.deepEqual(levels(), ["low", "high", "max"]);
			await page.user.click(await drawn('[data-providers-levels][data-open] [data-providers-level="max"]'));
			await waitFor(() => assert.equal(picks.length, 1));
			assert.deepEqual(picks, [{ ...onSparse, thinking: "max" }]);
			assert.deepEqual(page.errors, []);
		});
});
