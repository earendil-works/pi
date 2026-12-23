// The model picker (`model-picker.tsx`) in a page of its own. Over the real server's model providers
// (`useSessionModels`): with the model list open, a model added to one provider renders only its own row (every other row
// keeps its listed object: the provider's list keeps an unchanged model's row), and a provider joining leaves the list
// open, its rows as they were while its models are held back at the link, then added. With models of the test's own: a
// phone's row opens the model search in a drawer, Thinking a dropdown in place; the thinking levels are the model's own,
// the one it runs at shown and checked, picked once. On the picker page (`test/plugins/providers-picker`, its app drawn at
// its address): each state's words (read-only as text, no models, a choice not offered, its empty list), the groups
// nearest first, a ranked search and its no match, Enter taking the first, a level keeping the model, a model keeping the
// level, a reselect changing nothing, no history moved; the controls' own ids and the search's name; in a make form Escape
// dismissing only the list and Enter picking (the browser's `model-picker.test.ts`, ERNDL-1768). The providers the person
// chose come first the next time the list opens, on this device (a stored page slot): after a remount from page state and
// after a page load.
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, RowList, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { createRef, type RefObject, useState } from "react";
import { modelProvider } from "../../../test/component-world.node.ts";
import pickerPage from "../../../test/plugins/providers-picker/web.tsx";
import { Known, remount } from "../../../test/stored-slots.tsx";
import { worldPage } from "../../../test/world-page.tsx";
import { CompatibleKind, type ModelId, type ModelInfo, type ProviderId } from "../contract.ts";
import { type ModelPickerHandle, useSessionModels } from "../contract.web.ts";
import { ModelPickerView } from "../model-picker.tsx";
import { ModelProviderModels } from "../own.ts";
import { configured, signedIn } from "./provider-case.node.ts";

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

/** The page's text at `selector` (none: `""`). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

/** The element at `selector` (it is drawn). */
const at = (selector: string) => document.querySelector<HTMLElement>(selector)!;

/** Opens `handle`'s list once it can. */
async function opens(handle: RefObject<ModelPickerHandle | null>): Promise<void> {
	await waitFor(() => assert.ok(handle.current !== null));
	handle.current!.open();
}

describe("the model picker's rows", () => {
	/** An endpoint of `person`'s in `workspace` named `name`, with ten models. */
	async function ofTen(workspace: WorkspaceId, person: PersonId, name: string): Promise<ProviderId> {
		const provider = await signedIn(CompatibleKind.name, { workspace, person, name });
		await configured(provider, {
			models: Array.from({ length: 10 }, (_, n) => ({ id: `${name.toLowerCase()}-m${n}` })),
		});
		return provider;
	}

	/** The owner's page over three such endpoints. */
	async function opened() {
		const { page, alpha } = await worldPage({ as: "owner", builtIns: [] }, async ({ pi, person }) => {
			const alpha = await ofTen(pi, person, "Alpha");
			for (const name of ["Beta", "Gamma"]) await ofTen(pi, person, name);
			return { alpha };
		});
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} workspace={page.pi} />);
		return {
			page,
			handle,
			alpha,
			/** Tells Alpha's models again, one more: every one a new object on the page. */
			add: () => configured(alpha, { models: [{ id: "alpha-new" }] }),
		};
	}

	it("renders only the row a change touches, and stays open while a provider joining loads", async () => {
		const { page, handle, alpha, add } = await opened();
		await opens(handle);
		await waitFor(() => assert.equal(shownRows(), 30));
		await page.loaded();
		page.rendered("ModelRow");
		await add();
		await waitFor(() => assert.equal(shownRows(), 31));
		await page.loaded();
		assert.deepEqual(page.rendered("ModelRow"), [`${alpha}\nalpha-new`], "only the added model's row");
		page.rendered("ModelPickerView");
		page.frames.gate(ModelProviderModels.name);
		await ofTen(page.pi, page.person, "Delta");
		// The list's change drew the picker again: still open, its rows as they were while Delta loads.
		await waitFor(() => assert.notEqual(page.rendered("ModelPickerView").length, 0));
		await waitFor(() => assert.ok(page.frames.held().length > 0, "its models asked for"));
		assert.equal(shownRows(), 31, "the list stays open");
		page.frames.release();
		await waitFor(() => assert.equal(shownRows(), 41));
		assert.ok(document.querySelector("[data-providers-models]") !== null, "still open");
	});

	it("keeps its handle while what opens the list stays", async () => {
		const { page, handle, add } = await opened();
		await waitFor(() => assert.ok(handle.current !== null));
		await page.loaded();
		const first = handle.current;
		page.rendered("ModelPickerView");
		// A provider's models told again: the picker draws again, the list closed as it was.
		await add();
		await waitFor(() => assert.notEqual(page.rendered("ModelPickerView").length, 0));
		assert.equal(handle.current, first, "the same handle");
	});
});

describe("the model picker", () => {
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
		await page.loaded();
		assert.equal(page.rendered("ModelRow").length, alone, "only the new provider's rows rendered");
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
		});
});

describe("the picker's thinking levels, read-only", () => {
	const sparse: ModelInfo = { ...model("flash"), reasoning: true, thinkingLevels: ["low", "high", "max"] };
	const SPARSE_ROWS = [{ provider: alpha, name: "Test", providerName: "Test", models: [sparse] }];
	const onSparse: ModelChoice = { provider: alpha, model: sparse.model, thinking: "medium" };

	it("show the level it runs at read-only too, as text and as a row", async () => {
		const page = await componentPage({ builtIns: ["things"] });
		page.render(
			<div>
				<div data-read="text">
					<ModelPickerView models={SPARSE_ROWS} value={onSparse} />
				</div>
				<div data-read="row">
					<RowList>
						<ModelPickerView models={SPARSE_ROWS} value={onSparse} variant="rows" />
					</RowList>
				</div>
			</div>,
		);
		await waitFor(() => assert.notEqual(text('[data-read="text"]'), ""));
		assert.match(text('[data-read="text"]'), /high$/);
		assert.match(text('[data-read="row"]'), /high$/);
	});
});

/** The picker page's pickers (`test/plugins/providers-picker`), its main picker's triggers and its choice. */
const MAIN = '[data-picker="main"]';
const MODEL = `${MAIN} [data-providers-model-trigger]`;
const LEVEL = `${MAIN} [data-providers-thinking]`;
const MODELS = "[data-providers-models]";
const SEARCH = `${MODELS} [data-providers-search]`;

/** The main picker's choice as the page shows it (`provider/model/level`). */
const choice = () => text("[data-choice]");

/** The page as a frame draws it: the app its address names. */
function Frame() {
	return <PageView current={true} page={usePageView()} />;
}

// The browser's `model-picker.test.ts` keeps what only a browser has (ERNDL-1768): the loading skeletons' colours and
// focus, the search's focus on a click and not on a tap, the check marks seen, Back across a hash entry, Chromium's
// accessible names, and a native submit; one run each, at the width its step needs.
describe("the model picker on the picker page", () => {
	/** The picker page, home drawing it (its app the address names). */
	const open = async () => {
		const page = await componentPage({
			// The providers plugin's page facet contributes to the mentions', the transcript's and the preferences'
			// registries too.
			builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
			facets: [{ name: "providers-picker", facet: pickerPage }],
			address: "/?app=roam-providers-picker.home",
		});
		page.render(<Frame />);
		await drawn(MODEL);
		await page.loaded();
		return page;
	};

	it("shows each state: read-only as text, no models, a choice not offered", async () => {
		const page = await open();
		assert.ok(document.querySelector('[data-picker="read"] button') === null, "read-only: no trigger");
		assert.match(text('[data-picker="read"]'), /^Claude Sonnet\s*\(Anthropic\)\s*high$/);
		assert.ok(
			document.querySelector('[data-picker="loading"] [data-providers-picker="loading"]') !== null,
			"loading",
		);
		// No models, a choice to make: it asks all the same; a provider offering no model is no model to pick, the same.
		assert.equal(text('[data-picker="none"]'), "Choose a model");
		assert.equal(text('[data-picker="empty-account"]'), "Choose a model");
		// A choice not offered: marked, its level shown.
		const notOffered = text('[data-picker="gone"]');
		assert.ok(
			notOffered.includes("gone") && notOffered.includes("Not available here") && notOffered.includes("off"),
			notOffered,
		);
		// A choice with no models at all still shows, marked; it opens all the same, its list saying there are none.
		const goneNone = text('[data-picker="gone-none"]');
		assert.ok(goneNone.includes("gone") && goneNone.includes("Not available here"), goneNone);
		await page.user.click(at('[data-picker="gone-none"] [data-providers-model-trigger]'));
		await waitFor(() => assert.ok(text(MODELS).includes("No models here"), "the list says there are none"));
		await page.user.keyboard("{Escape}");
		await gone(MODELS);
		// Nothing chosen, read-only: says so; one to choose with asks, with no level to set.
		assert.equal(text('[data-picker="read-none"]'), "No model chosen");
		assert.equal(text(MODEL), "Choose a model");
		assert.equal(at(MODEL).dataset.variant, "default", "a form's field trigger");
		assert.equal(at('[data-picker="focus"] [data-providers-model-trigger]').dataset.variant, "ghost");
		assert.ok(document.querySelector(LEVEL) === null, "no level to set");
	});

	it("picks a model and a level: groups, a ranked search, no match, the level kept, a reselect changing nothing", async () => {
		const page = await open();
		const moves = page.moves.length;
		await page.user.click(at(MODEL));
		await drawn(SEARCH);
		// The rows come nearest last: nothing in use or chosen here, the nearest group shows on top.
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>(`${MODELS} [data-providers-group]`)].map(
				(group) => group.dataset.providersGroup,
			),
			["b", "a"],
		);
		// Each grouped row names its provider too: the list opens scrolled to the chosen row, its group's label out of sight.
		assert.match(text(`${MODELS} [data-providers-model="gpt"]`), /GPT\s*OpenAI/);
		await page.user.type(at(SEARCH), "zzz");
		await waitFor(() => assert.equal(document.querySelectorAll(`${MODELS} [data-providers-model]`).length, 0));
		assert.match(text(MODELS), /No models found\./, "nothing matches: No models found.");
		await page.user.clear(at(SEARCH));
		// A search by the provider's name, ranked, the provider beside the model; Enter takes the first.
		await page.user.type(at(SEARCH), "openai");
		await waitFor(() => assert.equal(document.querySelectorAll(`${MODELS} [data-providers-model]`).length, 1));
		assert.match(text(`${MODELS} [data-providers-model="gpt"]`), /GPT\s*OpenAI/);
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(choice(), "b/gpt/medium", "Enter took the first"));
		await gone(MODELS, "a pick closed the list");
		assert.match(text(MODEL), /^GPT\s*\(OpenAI\)$/);
		assert.ok(document.querySelector(LEVEL) === null, "no reasoning: no level");
		// A reasoning model: its level shows, kept from the choice.
		await page.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await page.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await waitFor(() => assert.equal(choice(), "a/sonnet/medium"));
		await drawn(LEVEL);
		// Its full name and its short form, both drawn: the narrow toolbar's CSS shows one (composer.test.ts holds which).
		assert.equal(text(LEVEL), "mediummed");
		// A level keeps the model.
		await page.user.click(at(LEVEL));
		await drawn(OPEN_HIGH);
		await page.user.click(at(OPEN_HIGH));
		await waitFor(() => assert.equal(choice(), "a/sonnet/high"));
		await waitFor(() => assert.equal(at(LEVEL).getAttribute("aria-expanded"), "false", "the levels closed"));
		assert.equal(text(LEVEL), "high");
		// The level and the model there are, picked again, change nothing.
		const changes = text("[data-changes]");
		await page.user.click(at(LEVEL));
		await drawn(OPEN_HIGH);
		await page.user.click(at(OPEN_HIGH));
		await waitFor(() => assert.equal(at(LEVEL).getAttribute("aria-expanded"), "false"));
		await page.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await page.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await gone(MODELS, "the model picked again closed the list");
		assert.equal(text("[data-changes]"), changes, "a reselect reported no change");
		assert.equal(choice(), "a/sonnet/high");
		// A model without reasoning keeps the level, and hides it.
		await page.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="haiku"]`);
		await page.user.click(at(`${MODELS} [data-providers-model="haiku"]`));
		await waitFor(() => assert.equal(choice(), "a/haiku/high"));
		await gone(LEVEL);
		assert.deepEqual(page.moves.slice(moves), [], "the lists move no history");
	});

	it("Enter chooses the first fuzzy match with its provider", async () => {
		const page = await open();
		await page.user.click(at(MODEL));
		await drawn(SEARCH);
		await page.user.type(at(SEARCH), "cld hku");
		await waitFor(() => assert.equal(shownRows(), 1));
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(choice(), "a/haiku/medium"));
		await gone(MODELS);
	});

	it("the picker names its own controls, with ids of their own", async () => {
		const page = await open();
		await page.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await page.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await drawn(LEVEL);
		assert.notEqual(at(MODEL).id, at(LEVEL).id, "the triggers' ids");
		assert.ok(at(MODEL).id !== "" && at(LEVEL).id !== "", "each trigger has an id");
		await page.user.click(at(MODEL));
		await drawn(SEARCH);
		assert.equal(at(SEARCH).getAttribute("aria-labelledby"), null, "the search names itself");
		assert.ok(page.screen.queryByRole("combobox", { name: "Search models" }) !== null, "the search's name");
	});

	it("in a make form, Escape dismisses only the list and Enter picks without submitting", async () => {
		const page = await open();
		const model = "[data-make-form] [data-providers-model-trigger]";
		const level = "[data-make-form] [data-providers-thinking]";
		await page.user.click(at("[data-open-form]"));
		await drawn(model);
		await page.user.click(at(model));
		await drawn(SEARCH);
		await page.user.type(at(SEARCH), "claude");
		await page.user.keyboard("{Escape}");
		await gone(MODELS);
		assert.ok(document.querySelector(model) !== null, "Escape in the search left the form");
		await page.user.click(at(model));
		// The whole list again, no more what the search left of it.
		await waitFor(() => assert.equal(document.querySelectorAll(`${MODELS} [data-providers-group]`).length, 2));
		await page.loaded();
		await page.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await drawn(level);
		await page.user.click(at(level));
		await drawn(OPEN_HIGH);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(at(level).getAttribute("aria-expanded"), "false", "the levels closed"));
		assert.ok(document.querySelector(model) !== null, "Escape in the levels left the form");
		await page.user.click(at(model));
		await drawn(SEARCH);
		await page.user.type(at(SEARCH), "haiku");
		await waitFor(() => assert.equal(shownRows(), 1));
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(choice(), "a/haiku/medium", "Enter picked"));
		assert.ok(document.querySelector(model) !== null, "Enter in the search left the form");
	});
});

describe("the providers chosen on this device", () => {
	/** `person`'s record of the providers chosen, as the base names it. */
	const recordOf = (person: PersonId) => `pi.page-slot:${person}:pi.providers.recent-providers:`;

	/**
	 * What it holds once `provider` alone was chosen, at `at`, written at `lastUse`: what the first case finds there and
	 * the second starts from.
	 */
	const chosen = (provider: ProviderId, at: number, lastUse = at) => ({
		version: 1,
		lastUse,
		value: { [provider]: at } as Record<ProviderId, number>,
	});

	/** A page over a provider in Pi, one in Team and one in a place there, its storage seeded with `storage`. */
	async function opened(storage: (person: PersonId, providers: readonly ProviderId[]) => Record<string, string>) {
		const { page, inner, providers } = await worldPage(
			{ builtIns: [] },
			async ({ pi, team, person, place, role }) => {
				await role(pi, "viewer");
				const inner = await place("Inner");
				const providers: ProviderId[] = [];
				for (const [workspace, name] of [
					[pi, "Alpha"],
					[team, "Beta"],
					[inner, "Gamma"],
				] as const)
					providers.push((await modelProvider(workspace, person, name)) as ProviderId);
				for (const [key, value] of Object.entries(storage(person, providers))) localStorage.setItem(key, value);
				return { inner, providers };
			},
		);
		const [first, second, third] = providers as [ProviderId, ProviderId, ProviderId];
		return { page, inner, alpha: first, beta: second, gamma: third };
	}

	/** The picker with no model chosen, drawn once the page knows its person (so its list reads her record). */
	function Mounted({
		handle,
		mount,
		workspace,
	}: {
		readonly handle: RefObject<ModelPickerHandle | null>;
		readonly mount: number;
		readonly workspace: WorkspaceId;
	}) {
		return (
			<Known>
				<div data-mount={mount}>
					<Picker handle={handle} workspace={workspace} />
				</div>
			</Known>
		);
	}

	/** Opens the picker's list once it can, and waits for its rows. */
	async function openList(page: ComponentPage, handle: RefObject<ModelPickerHandle | null>): Promise<void> {
		await page.loaded();
		await opens(handle);
		await waitFor(() => assert.equal(shownRows(), 6));
	}

	/** The open list's groups, in order. */
	const groups = () =>
		[...document.querySelectorAll<HTMLElement>("[data-providers-group]")].map(
			(group) => group.dataset.providersGroup,
		);

	it("come first the next time the list opens: after a remount from page state", async () => {
		// The raw key the order was kept under before, naming Beta: ignored.
		const { page, inner, alpha, beta, gamma } = await opened((_person, [, beta]) => ({
			"pi.providers.recent-providers": JSON.stringify({ [beta!]: 5 }),
		}));
		const first = createRef<ModelPickerHandle>();
		page.render(<Mounted handle={first} mount={1} workspace={inner} />);
		await openList(page, first);
		assert.deepEqual(groups(), [gamma, beta, alpha], "none chosen: nearest first");
		const before = Date.now();
		await page.user.click(await drawn(`[data-providers-group="${alpha}"] [data-providers-model="faux-1"]`));
		const record = recordOf(page.person);
		await waitFor(() => assert.ok(localStorage.getItem(record) !== null));
		// The pick's own time, then the record's: two reads of the clock, so they may differ.
		const { version, lastUse, value } = JSON.parse(localStorage.getItem(record)!) as ReturnType<typeof chosen>;
		const at = value[alpha]!;
		assert.ok(before <= at && at <= lastUse, "at the pick");
		assert.deepEqual({ version, lastUse, value }, chosen(alpha, at, lastUse), "what a page load starts from");
		// The record gone: what the remount's list shows comes from page state; no model is chosen in it.
		localStorage.removeItem(record);
		const second = createRef<ModelPickerHandle>();
		await remount(page, <Mounted handle={second} mount={2} workspace={inner} />);
		await openList(page, second);
		assert.deepEqual(groups(), [alpha, gamma, beta], "a remount: the chosen one first");
	});

	it("come first the next time the list opens: after a page load", async () => {
		const { page, inner, alpha, beta, gamma } = await opened((person, [alpha]) => ({
			[recordOf(person)]: JSON.stringify(chosen(alpha!, Date.now())),
		}));
		const handle = createRef<ModelPickerHandle>();
		page.render(<Mounted handle={handle} mount={3} workspace={inner} />);
		await openList(page, handle);
		assert.deepEqual(groups(), [alpha, gamma, beta], "a page load: the chosen one first");
	});
});
