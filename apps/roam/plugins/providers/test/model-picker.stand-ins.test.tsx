// The model picker over the session's models on page stand-ins (`model-picker.tsx` with `useSessionModels`, the real
// ones; 3 providers of 10 models): with the model list open, a model added to one provider renders only its own row
// (every other row keeps its listed object: the provider's list keeps an unchanged model's row), and a provider joining
// leaves the list open, its rows added once its hold is ready. On the picker page (`test/plugins/providers-picker`, its
// app drawn at its address): each state's words (read-only as text, no models, a choice not offered, its empty list),
// the groups nearest first, a ranked search and its no match, Enter taking the first, a level keeping the model, a
// model keeping the level, a reselect changing nothing, no history moved; the controls' own ids and the search's name;
// in a make form Escape dismissing only the list and Enter picking (the browser's `model-picker.test.ts`, ERNDL-1768). The
// providers the person chose come first the next time the list opens, on this device (a stored page slot): after a
// remount from page state and after a page load.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, plugin } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInList,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, RowList, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { createRef, type RefObject, useState } from "react";
import pickerPage from "../../../test/plugins/providers-picker/web.tsx";
import { anna, Known, remount, storageNow } from "../../../test/slot-pages.tsx";
import { ListedProvider, type ModelId, ModelInfo, type ProviderId, SessionModels } from "../contract.ts";
import { type ModelPickerHandle, useSessionModels } from "../contract.web.ts";
import { ModelPickerView } from "../model-picker.tsx";
import { ModelProviderModels } from "../own.ts";

const pi = ids.workspace("pi");
const [alpha, beta, gamma, delta] = ["p-a", "p-b", "p-c", "p-d"] as ProviderId[];

/** A model named `name`. */
const model = (name: string): ModelInfo => ({
	model: name as ModelId,
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** A provider's models, by name: the order `ModelProviderModels` lists them in. */
const Models = ordered(ModelInfo, { key: ["model"], order: ["name", "model"] });

/** `delta`'s ten models, told once its `loaded` settles. */
const DeltaRows = plugin("test.providers-picker").local("delta-rows", {
	version: 1,
	params: {},
	members: { rows: Models },
});

/** Each provider's models as a list the test sets. */
const listOfTen = (provider: string): StandInList<typeof ModelInfo> =>
	standInRows(`models-${provider}`, Models, ten(provider));

/** Ten models of `provider`, each a new object. */
const ten = (provider: string): ModelInfo[] => Array.from({ length: 10 }, (_, n) => model(`${provider}-m${n}`));

/**
 * The session's list and each provider's models as the test sets them; `delta`'s models told once `loaded` settles
 * (its hold loads till then).
 */
function served(
	listed: StandInList<typeof ListedProvider>,
	models: ReadonlyMap<ProviderId, StandInList<typeof ModelInfo>>,
	loaded: Promise<void>,
): StandIn {
	return {
		serve: (host, calls) => {
			for (const list of models.values()) list.serve(host);
			listed.serve(host);
			host.serve(DeltaRows, (_params, self) => ({
				rows: self.ordered(async () => {
					await loaded;
					return { value: ten(delta), detach: () => {} };
				}),
			}));
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					// The page reads the listed providers alone.
					providers: constant([]),
					listed: listed.list(self, "listed").value,
					complete: constant(true),
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
					typed: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "typed", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				ModelProviderModels,
				({ provider }, _principal, _admitted, self) => ({
					providerName: constant(`${provider} name`),
					refreshedAt: constant({ kind: "none" as const }),
					defined: constant(""),
					models:
						provider === delta
							? self.list("models", self.get(DeltaRows, {}).rows).value
							: models.get(provider)!.list(self, "models").value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** The order of the listed providers. */
const Listed = ordered(ListedProvider, { key: ["provider"], order: ["at"] });

/** `providers` listed, nearest last, each named by its provider. */
function listedOf(providers: readonly ProviderId[]): ListedProvider[] {
	return providers.map((provider, at) => ({ provider, name: `${provider} name`, at }));
}

/** The picker over the session's models, its handle in `handle` once it can open its list. */
function Picker({ handle }: { readonly handle: RefObject<ModelPickerHandle | null> }) {
	const models = useSessionModels(pi, "new");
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

/** How many model rows the open list shows. */
const shownRows = () => document.querySelectorAll("[data-providers-model]").length;

describe("the model picker's rows", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("opens a phone row's model search in a drawer, keeping Thinking in place", async () => {
		const p = await pageStandIns({ builtIns: ["things"], viewport: PHONE }, context);
		page = p;

		const models: ModelInfo[] = [
			{ ...model("first"), reasoning: true, thinkingLevels: [...THINKING_LEVELS] },
			model("other"),
		];
		const providers = [{ provider: alpha, name: "Personal", providerName: "Test", models }];
		const value: ModelChoice = { provider: alpha, model: models[0]!.model, thinking: "high" };
		const picks: (ModelChoice | null)[] = [];
		const draw = (edit: boolean) =>
			p.render(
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
			await p.user.click(at("[data-providers-model-trigger]"));
			return p.screen.findByPlaceholderText("Search models");
		};
		await p.screen.findByRole("button", { name: /Model.*first/ });
		const search = await open();
		assert.ok(
			search.closest("[data-things-row-sheet]")?.querySelector("[data-things-drawer-handle]"),
			"the phone model list uses the standard bottom drawer",
		);
		const dialog = p.screen.getByRole("dialog", { name: "Model" });
		assert.equal(
			dialog.querySelector("[data-providers-name]")?.textContent,
			"first",
			"the row header names the current model",
		);
		await p.user.type(search, "missing");
		await p.screen.findByText("No models found.");
		p.behavior.setViewport(DESKTOP);
		await waitFor(() => assert.ok(document.querySelector("[data-things-row-sheet] [data-sheet-close]")));
		assert.equal(
			(await p.screen.findByPlaceholderText<HTMLInputElement>("Search models")).value,
			"missing",
			"rotating keeps the query",
		);
		p.behavior.setViewport(PHONE);
		await waitFor(() => assert.ok(document.querySelector("[data-things-row-sheet] [data-things-drawer-handle]")));
		await p.user.clear(await p.screen.findByPlaceholderText("Search models"));
		await p.user.click(at('[data-providers-model="first"]'));
		await waitFor(() => assert.ok(!document.querySelector("[data-providers-models]")));
		assert.deepEqual(picks, [], "no write on reselect");
		await open();
		await p.user.click(at('[data-providers-model="other"]'));
		assert.deepEqual(picks, [{ ...value, model: "other" }]);
		await open();
		await p.user.click(at("[data-providers-no-model]"));
		assert.deepEqual(picks, [{ ...value, model: "other" }, null]);
		await p.user.click(at("[data-providers-thinking]"));
		await waitFor(() => assert.ok(document.querySelector('[data-open] [data-providers-level="high"]')));
		assert.ok(!document.querySelector("[data-things-row-sheet]"), "a fixed list stays a dropdown");
		await p.user.keyboard("{Escape}");
		await open();
		draw(false);
		await waitFor(() =>
			assert.ok(!document.querySelector("[data-things-row-sheet]"), "permission loss ends the drawer"),
		);
		draw(true);
		await p.screen.findByRole("button", { name: /Model.*first/ });
		assert.ok(!document.querySelector("[data-things-row-sheet]"));
		p.behavior.setViewport(DESKTOP);
		await waitFor(() => assert.ok(document.querySelector('[data-providers-model-trigger][role="combobox"]')));
		assert.ok(!(await open()).closest("[data-things-row-sheet]"), "desktop search is anchored");
		p.behavior.setViewport(PHONE);
		await waitFor(() => assert.ok(!document.querySelector("[data-providers-models]")));
		assert.deepEqual(p.errors, []);
	});

	it("renders only the row a change touches, and stays open while a provider joining loads", async () => {
		const providers = standInRows("listed", Listed, listedOf([alpha, beta, gamma]));
		const models = new Map([alpha, beta, gamma].map((provider) => [provider, listOfTen(provider)]));
		const loaded = Promise.withResolvers<void>();
		page = await pageStandIns({ serve: [served(providers, models, loaded.promise)] }, context);
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} />);
		await waitFor(() => assert.ok(handle.current !== null));
		handle.current!.open();
		await waitFor(() => assert.equal(shownRows(), 30));
		page.rendered("ModelRow");
		// Alpha's models told again, every one a new object, one model more.
		models.get(alpha)!.set([...ten(alpha), model("p-a-new")]);
		await waitFor(() => assert.equal(shownRows(), 31));
		assert.deepEqual(page.rendered("ModelRow"), [`${alpha}\np-a-new`], "only the added model's row");
		providers.set(listedOf([alpha, beta, gamma, delta]));
		// The list's change drew the picker again: still open, its rows as they were while Delta loads.
		await waitFor(() => assert.notEqual(page!.rendered("ModelPickerView").length, 0));
		assert.equal(shownRows(), 31, "the list stays open");
		loaded.resolve();
		await waitFor(() => assert.equal(shownRows(), 41));
		assert.deepEqual(page.errors, []);
	});

	it("keeps its handle while what opens the list stays", async () => {
		const providers = standInRows("listed", Listed, listedOf([alpha, beta, gamma]));
		const models = new Map([alpha, beta, gamma].map((provider) => [provider, listOfTen(provider)]));
		page = await pageStandIns({ serve: [served(providers, models, Promise.withResolvers<void>().promise)] }, context);
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} />);
		await waitFor(() => assert.ok(handle.current !== null));
		const first = handle.current;
		page.rendered("ModelPickerView");
		// A provider's models told again: the picker draws again, the list closed as it was.
		models.get(alpha)!.set([...ten(alpha), model("p-a-new")]);
		await waitFor(() => assert.notEqual(page!.rendered("ModelPickerView").length, 0));
		assert.equal(handle.current, first, "the same handle");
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
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** A picker holding its choice, `onSparse` first; every change it reports is in the answer. */
	const picker = async (variant: "field" | "ghost" | "rows") => {
		page = await pageStandIns({ builtIns: ["things"], viewport: DESKTOP }, context);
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
		await drawn(TRIGGER);
		return { user: page.user, picks };
	};

	for (const variant of ["field", "ghost", "rows"] as const)
		it(`are the model's own, the one it runs at shown and checked, and showing it writes nothing (${variant})`, async () => {
			const { user, picks } = await picker(variant);
			assert.equal(text(TRIGGER), "high", "medium runs at high");
			await user.click(at(TRIGGER));
			await waitFor(() => assert.notEqual(levels().length, 0));
			assert.deepEqual(levels(), ["low", "high", "max"]);
			assert.equal(checked()?.dataset.providersLevel, "high");
			await user.click(at(OPEN_HIGH));
			await waitFor(() => assert.equal(at(TRIGGER).getAttribute("aria-expanded"), "false"));
			assert.deepEqual(picks, [], "neither shown nor picked again");
			await user.click(at(TRIGGER));
			await waitFor(() => assert.notEqual(levels().length, 0));
			assert.deepEqual(levels(), ["low", "high", "max"]);
			await user.click(at('[data-providers-levels][data-open] [data-providers-level="max"]'));
			await waitFor(() => assert.equal(picks.length, 1));
			assert.deepEqual(picks, [{ ...onSparse, thinking: "max" }]);
		});

	it("show the level it runs at read-only too, as text and as a row", async () => {
		page = await pageStandIns({ builtIns: ["things"], viewport: DESKTOP }, context);
		page.render(
			<div>
				<div data-read="text">
					<ModelPickerView models={rows} value={onSparse} />
				</div>
				<div data-read="row">
					<RowList>
						<ModelPickerView models={rows} value={onSparse} variant="rows" />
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

/** The page's text at `selector` (none: `""`). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

/** The main picker's choice as the page shows it (`provider/model/level`). */
const choice = () => text("[data-choice]");

/** The element at `selector` (it is drawn). */
const at = (selector: string) => document.querySelector<HTMLElement>(selector)!;

/** Waits until `selector` is drawn (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/**
 * The levels open, their high level: Base UI's select keeps its popup in the document while closed, its positioner then
 * taking no pointer (`pointer-events: none`), so a level is there before it can be picked; a person waits for the
 * popup to open (`data-open`).
 */
const OPEN_HIGH = '[data-providers-levels][data-open] [data-providers-level="high"]';

/** Waits until `selector` is gone (`message` names the wait). */
const gone = (selector: string, message = `${selector} gone`) =>
	waitFor(() => assert.ok(document.querySelector(selector) === null, message));

/** The page as a frame draws it: the app its address names. */
function Frame() {
	return <PageView current={true} page={usePageView()} />;
}

// The browser's `model-picker.test.ts` keeps what only a browser has (ERNDL-1768): the loading skeletons' colours and
// focus, the search's focus on a click and not on a tap, the check marks seen, Back across a hash entry, Chromium's
// accessible names, and a native submit; one run each, at the width its step needs.
describe("the model picker on the picker page", () => {
	let page: PageStandIns;
	afterEach(() => page.close(context));

	/** The picker page, home drawing it (its app the address names). */
	const open = async () => {
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				// The providers plugin's page facet contributes to the mentions', the transcript's and the preferences'
				// registries too.
				builtIns: ["things", "mentions", "transcript", "preferences", "providers"],
				facets: [{ name: "providers-picker", facet: pickerPage }],
				address: "/?app=roam-providers-picker.home",
			},
			context,
		);
		page.render(<Frame />);
		await drawn(MODEL, "the picker page");
		return page;
	};

	it("shows each state: read-only as text, no models, a choice not offered", async () => {
		const p = await open();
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
		await p.user.click(at('[data-picker="gone-none"] [data-providers-model-trigger]'));
		await waitFor(() => assert.ok(text(MODELS).includes("No models available"), "the list says there are none"));
		await p.user.keyboard("{Escape}");
		await gone(MODELS);
		// Nothing chosen, read-only: says so; one to choose with asks, with no level to set.
		assert.equal(text('[data-picker="read-none"]'), "No model chosen");
		assert.equal(text(MODEL), "Choose a model");
		assert.equal(at(MODEL).dataset.variant, "default", "a form's field trigger");
		assert.equal(at('[data-picker="focus"] [data-providers-model-trigger]').dataset.variant, "ghost");
		assert.ok(document.querySelector(LEVEL) === null, "no level to set");
		assert.deepEqual(p.errors, []);
	});

	it("picks a model and a level: groups, a ranked search, no match, the level kept, a reselect changing nothing", async () => {
		const p = await open();
		const moves = p.log.moves.length;
		await p.user.click(at(MODEL));
		await drawn(SEARCH, "the list open");
		// The rows come nearest last: nothing in use or chosen here, the nearest group shows on top.
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>(`${MODELS} [data-providers-group]`)].map(
				(group) => group.dataset.providersGroup,
			),
			["b", "a"],
		);
		// Each grouped row names its provider too: the list opens scrolled to the chosen row, its group's label out of sight.
		assert.match(text(`${MODELS} [data-providers-model="gpt"]`), /GPT\s*OpenAI/);
		await p.user.type(at(SEARCH), "zzz");
		await waitFor(() => assert.equal(document.querySelectorAll(`${MODELS} [data-providers-model]`).length, 0));
		assert.match(text(MODELS), /No models found\./, "nothing matches: No models found.");
		await p.user.clear(at(SEARCH));
		// A search by the provider's name, ranked, the provider beside the model; Enter takes the first.
		await p.user.type(at(SEARCH), "openai");
		await waitFor(() => assert.equal(document.querySelectorAll(`${MODELS} [data-providers-model]`).length, 1));
		assert.match(text(`${MODELS} [data-providers-model="gpt"]`), /GPT\s*OpenAI/);
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(choice(), "b/gpt/medium", "Enter took the first"));
		await gone(MODELS, "a pick closed the list");
		assert.match(text(MODEL), /^GPT\s*\(OpenAI\)$/);
		assert.ok(document.querySelector(LEVEL) === null, "no reasoning: no level");
		// A reasoning model: its level shows, kept from the choice.
		await p.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await p.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await waitFor(() => assert.equal(choice(), "a/sonnet/medium"));
		await drawn(LEVEL, "the level");
		// Its full name and its short form, both drawn: the narrow toolbar's CSS shows one (composer.test.ts holds which).
		assert.equal(text(LEVEL), "mediummed");
		// A level keeps the model.
		await p.user.click(at(LEVEL));
		await drawn(OPEN_HIGH, "the levels open");
		await p.user.click(at(OPEN_HIGH));
		await waitFor(() => assert.equal(choice(), "a/sonnet/high"));
		await waitFor(() => assert.equal(at(LEVEL).getAttribute("aria-expanded"), "false", "the levels closed"));
		assert.equal(text(LEVEL), "high");
		// The level and the model there are, picked again, change nothing.
		const changes = text("[data-changes]");
		await p.user.click(at(LEVEL));
		await drawn(OPEN_HIGH, "the levels open again");
		await p.user.click(at(OPEN_HIGH));
		await waitFor(() => assert.equal(at(LEVEL).getAttribute("aria-expanded"), "false"));
		await p.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await p.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await gone(MODELS, "the model picked again closed the list");
		assert.equal(text("[data-changes]"), changes, "a reselect reported no change");
		assert.equal(choice(), "a/sonnet/high");
		// A model without reasoning keeps the level, and hides it.
		await p.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="haiku"]`);
		await p.user.click(at(`${MODELS} [data-providers-model="haiku"]`));
		await waitFor(() => assert.equal(choice(), "a/haiku/high"));
		await gone(LEVEL);
		assert.deepEqual(p.log.moves.slice(moves), [], "the lists move no history");
		assert.deepEqual(p.errors, []);
	});

	it("Enter chooses the first fuzzy match with its provider", async () => {
		const p = await open();
		await p.user.click(at(MODEL));
		await drawn(SEARCH);
		await p.user.type(at(SEARCH), "cld hku");
		await waitFor(() => assert.equal(shownRows(), 1));
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(choice(), "a/haiku/medium"));
		await gone(MODELS);
		assert.deepEqual(p.errors, []);
	});

	it("the picker names its own controls, with ids of their own", async () => {
		const p = await open();
		await p.user.click(at(MODEL));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await p.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await drawn(LEVEL);
		assert.notEqual(at(MODEL).id, at(LEVEL).id, "the triggers' ids");
		assert.ok(at(MODEL).id !== "" && at(LEVEL).id !== "", "each trigger has an id");
		await p.user.click(at(MODEL));
		await drawn(SEARCH);
		assert.equal(at(SEARCH).getAttribute("aria-labelledby"), null, "the search names itself");
		assert.ok(p.screen.queryByRole("combobox", { name: "Search models" }) !== null, "the search's name");
		assert.deepEqual(p.errors, []);
	});

	it("in a make form, Escape dismisses only the list and Enter picks without submitting", async () => {
		const p = await open();
		const model = "[data-make-form] [data-providers-model-trigger]";
		const level = "[data-make-form] [data-providers-thinking]";
		await p.user.click(at("[data-open-form]"));
		await drawn(model, "the make form");
		await p.user.click(at(model));
		await drawn(SEARCH);
		await p.user.type(at(SEARCH), "claude");
		await p.user.keyboard("{Escape}");
		await gone(MODELS);
		assert.ok(document.querySelector(model) !== null, "Escape in the search left the form");
		await p.user.click(at(model));
		await drawn(`${MODELS} [data-providers-model="sonnet"]`);
		await p.user.click(at(`${MODELS} [data-providers-model="sonnet"]`));
		await drawn(level);
		await p.user.click(at(level));
		await drawn(OPEN_HIGH, "the levels open");
		await p.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(at(level).getAttribute("aria-expanded"), "false", "the levels closed"));
		assert.ok(document.querySelector(model) !== null, "Escape in the levels left the form");
		await p.user.click(at(model));
		await drawn(SEARCH);
		await p.user.type(at(SEARCH), "haiku");
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(choice(), "a/haiku/medium", "Enter picked"));
		assert.ok(document.querySelector(model) !== null, "Enter in the search left the form");
		assert.deepEqual(p.errors, []);
	});
});

describe("the providers chosen on this device", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** Anna's record of the providers chosen, as the base names it. */
	const RECORD = `pi.page-slot:${anna}:pi.providers.recent-providers:`;

	/** A page of the picker over Alpha, Beta and Gamma, its storage seeded with `storage`. */
	async function opened(storage: Readonly<Record<string, string>>): Promise<PageStandIns> {
		const providers = standInRows("listed", Listed, listedOf([alpha, beta, gamma]));
		const models = new Map([alpha, beta, gamma].map((provider) => [provider, listOfTen(provider)]));
		return pageStandIns(
			{
				serve: [served(providers, models, Promise.withResolvers<void>().promise)],
				as: { person: anna, name: "Anna" },
				storage,
			},
			context,
		);
	}

	/** The picker with no model chosen, drawn once the page knows its person (so its list reads her record). */
	function Mounted({
		handle,
		mount,
	}: {
		readonly handle: RefObject<ModelPickerHandle | null>;
		readonly mount: number;
	}) {
		return (
			<Known>
				<div data-mount={mount}>
					<Picker handle={handle} />
				</div>
			</Known>
		);
	}

	/** Opens the picker's list once it can, and waits for its rows. */
	async function openList(handle: RefObject<ModelPickerHandle | null>): Promise<void> {
		await waitFor(() => assert.ok(handle.current !== null));
		handle.current!.open();
		await waitFor(() => assert.equal(shownRows(), 30));
	}

	/** The open list's groups, in order. */
	const groups = () =>
		[...document.querySelectorAll<HTMLElement>("[data-providers-group]")].map(
			(group) => group.dataset.providersGroup,
		);

	it("come first the next time the list opens: after a remount from page state, and a page load", async () => {
		// The raw key the order was kept under before, naming Beta: ignored.
		page = await opened({ "pi.providers.recent-providers": JSON.stringify({ [beta]: 5 }) });
		const first = createRef<ModelPickerHandle>();
		page.render(<Mounted handle={first} mount={1} />);
		await openList(first);
		assert.deepEqual(groups(), [gamma, beta, alpha], "none chosen: nearest first");
		await page.user.click(document.querySelector<HTMLElement>(`[data-providers-model="${alpha}-m0"]`)!);
		await waitFor(() => assert.ok(localStorage.getItem(RECORD) !== null));
		const kept = storageNow();
		// The record gone: what the remount's list shows comes from page state; no model is chosen in it.
		localStorage.removeItem(RECORD);
		const second = createRef<ModelPickerHandle>();
		await remount(page, <Mounted handle={second} mount={2} />);
		await openList(second);
		assert.deepEqual(groups(), [alpha, gamma, beta], "a remount: the chosen one first");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await opened(kept);
		const third = createRef<ModelPickerHandle>();
		page.render(<Mounted handle={third} mount={3} />);
		await openList(third);
		assert.deepEqual(groups(), [alpha, gamma, beta], "a page load: the chosen one first");
		assert.deepEqual(page.errors, []);
	});
});
