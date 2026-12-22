// The menu's model commands (`model-commands.tsx`) on page stand-ins, with the commands plugin's and the providers
// plugin's real page facets: Change model… and Thinking level… apply only while a holder mounts `ModelCommands`; Change
// model… lists the models grouped by provider, the provider in use first and the current model checked, ranks them with
// their provider's name while the query has words, and hands a pick of another model to the holder with its thinking
// level kept; Thinking level… shows only while the model reasons, the current level checked; of two holders on a page
// the one around the focus (its command scope) gets the pick; "model" typed lists Change model… first of the commands
// it matches as well, and Thinking level… by its search term; `ThinkingChoices` on another page says so for a model
// that doesn't reason, and for no model. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, CommandScope, command, useCommand } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { menuClosed, pickRow as pick, piKeysStandIn, menuRows as rows } from "../../../test/command-menu-rows.ts";
import type { ModelId, ModelInfo, ProviderId, ProviderRows } from "../contract.ts";
import { ModelCommands, ThinkingChoices } from "../contract.web.ts";

const [anthropic, openai] = [ids.thing("anthropic"), ids.thing("openai")] as ProviderId[];

/** A model named `name`, reasoning or not. */
const model = (name: string, reasoning = false): ModelInfo => ({
	model: name.toLowerCase().replaceAll(" ", "-") as ModelId,
	name,
	reasoning,
	thinkingLevels: reasoning ? [...THINKING_LEVELS] : ["off"],
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** A model with DeepSeek V4.1 Flash's levels on OpenCode Go (#13464): neither off, minimal, medium nor xhigh. */
const SPARSE: ModelInfo = { ...model("DeepSeek Flash", true), thinkingLevels: ["low", "high", "max"] };

/** Two providers, OpenAI's listed first (nearest last: the list's order). */
const ROWS: readonly ProviderRows[] = [
	{ provider: openai, name: "OpenAI", providerName: "OpenAI", models: [model("GPT Five", true), model("GPT Mini")] },
	{
		provider: anthropic,
		name: "Anthropic",
		providerName: "Anthropic",
		models: [model("Claude Sonnet", true), model("Claude Haiku")],
	},
];

const SONNET: ModelChoice = { provider: anthropic, model: "claude-sonnet" as ModelId, thinking: "low" };
const HAIKU: ModelChoice = { provider: anthropic, model: "claude-haiku" as ModelId, thinking: "low" };

/** What each holder was handed, by its name. */
const picked: { readonly holder: string; readonly choice: ModelChoice }[] = [];

/** A holder of a model choice among `models` in a command scope of its own, with a button to focus. */
function Holder({
	name,
	value,
	models = ROWS,
}: {
	readonly name: string;
	readonly value: ModelChoice | null;
	readonly models?: readonly ProviderRows[] | undefined;
}) {
	return (
		<CommandScope>
			<button data-holder={name} type="button" />
			<ModelCommands
				models={models}
				onChange={(choice) => void picked.push({ holder: name, choice })}
				value={value}
			/>
		</CommandScope>
	);
}

const acme = plugin("acme.models");
const acmeMessages = acme.messages({ en: { add: "Add model…", levels: "Levels" } });

/** A test plugin's command matching "model" as well as Change model… does. */
const AddModel: Command = { id: acme.id("add"), title: acmeMessages.message("add") };

/** A test plugin's command answering a page of `ThinkingChoices`, as another plugin's would. */
const Levels: Command = { id: acme.id("levels"), title: acmeMessages.message("levels") };

const acmeFacet = defineFacet((_host, self) => {
	command(self, AddModel);
	command(self, Levels);
	self.contribute(Translations, acmeMessages.translations);
});

/** A holder whose scope handles the test plugin's Add model… too. */
function AddingHolder() {
	useCommand(AddModel, () => {});
	return <Holder name="a" value={SONNET} />;
}

/** A holder answering Levels with the thinking levels of `value`, in a command scope of its own. */
function LevelsHolder({ value }: { readonly value: ModelChoice | null }) {
	useCommand(Levels, () => ({ page: <ThinkingChoices models={ROWS} onPick={() => {}} value={value} /> }));
	return <button data-holder="levels" type="button" />;
}

function opened(): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["commands", "providers", "mentions", "transcript", "things", "preferences"],
			facets: [{ name: "acme-models", facet: acmeFacet }],
			serve: [piKeysStandIn()],
		},
		context,
	);
}

/** The rows' texts: a title, then its hint. */
function texts(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"), (row) =>
		String(row.textContent),
	);
}

/** The group headings the menu shows. */
function groups(): readonly string[] {
	return Array.from(
		document.querySelectorAll("[data-command-menu] [data-command-group] > div:first-child"),
		(heading) => String(heading.textContent),
	);
}

/** The rows drawn with an icon: the checked one. */
function checked(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"))
		.filter((row) => row.querySelector("svg") !== null)
		.map((row) => String(row.getAttribute("data-command-row")));
}

/** Puts the focus in holder `name` (none: on nothing), then opens the menu, once its rows are there. */
async function openMenu(page: PageStandIns, name?: string): Promise<void> {
	if (name !== undefined) {
		await waitFor(() => assert.ok(document.querySelector(`[data-holder="${name}"]`) !== null, "the holder"));
		document.querySelector<HTMLElement>(`[data-holder="${name}"]`)?.focus();
	}
	await waitFor(async () => {
		if (document.querySelector("[data-command-menu]") === null) await page.user.keyboard("{Control>}k{/Control}");
		assert.ok(rows().length > 0, "the menu's rows");
	});
}

describe("the model commands", () => {
	let page: PageStandIns | undefined;
	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});
	afterEach(async () => {
		const done = page;
		page = undefined;
		picked.length = 0;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("apply only while a holder mounts them", async () => {
		page = await opened();
		page.render(<button data-holder="none" type="button" />);
		await openMenu(page);
		assert.ok(!rows().includes("Change model…") && !rows().includes("Thinking level…"), rows().join(", "));
	});

	it("list the models by provider, the one in use first, rank them while searching, and hand a pick over", async () => {
		page = await opened();
		page.render(<Holder name="a" value={SONNET} />);
		await openMenu(page, "a");
		await pick(page, "Change model…");
		await waitFor(() => assert.deepEqual(groups(), ["Anthropic", "OpenAI"], "the provider in use first"));
		assert.deepEqual(rows(), ["Claude Haiku", "Claude Sonnet", "GPT Five", "GPT Mini"]);
		assert.deepEqual(checked(), ["Claude Sonnet"]);
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "gpt");
		await waitFor(() => assert.deepEqual(texts(), ["GPT FiveOpenAI", "GPT MiniOpenAI"], "each with its provider"));
		await pick(page, "GPT Five");
		await waitFor(menuClosed);
		assert.deepEqual(picked, [
			{ holder: "a", choice: { provider: openai, model: "gpt-five" as ModelId, thinking: "low" } },
		]);
	});

	it("Enter picks the first fuzzy model match and keeps the level", async () => {
		page = await opened();
		page.render(<Holder name="a" value={SONNET} />);
		await openMenu(page, "a");
		await pick(page, "Change model…");
		await waitFor(() => assert.deepEqual(groups(), ["Anthropic", "OpenAI"]));
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "oai/gt");
		await waitFor(() => assert.deepEqual(rows(), ["GPT Five", "GPT Mini"]));
		await page.user.keyboard("{Enter}");
		await waitFor(menuClosed);
		assert.deepEqual(picked, [
			{ holder: "a", choice: { provider: openai, model: ids.model("gpt-five"), thinking: "low" } },
		]);
	});

	it("offer the thinking levels only while the model reasons, the current one checked", async () => {
		page = await opened();
		page.render(<Holder name="a" value={HAIKU} />);
		await openMenu(page, "a");
		assert.ok(rows().includes("Change model…") && !rows().includes("Thinking level…"), rows().join(", "));
		await page.user.keyboard("{Escape}");
		await waitFor(menuClosed);
		page.render(<Holder name="a" value={SONNET} />);
		await openMenu(page, "a");
		await pick(page, "Thinking level…");
		await waitFor(() => assert.deepEqual(rows(), ["off", "minimal", "low", "medium", "high", "xhigh", "max"]));
		assert.deepEqual(checked(), ["low"]);
		await pick(page, "high");
		await waitFor(menuClosed);
		assert.deepEqual(picked, [{ holder: "a", choice: { ...SONNET, thinking: "high" } }]);
	});

	// #13464
	it("offer only the levels the model runs at, the one it uses checked: picked again, it writes nothing", async () => {
		page = await opened();
		const value: ModelChoice = { provider: openai, model: SPARSE.model, thinking: "medium" };
		page.render(<Holder models={[{ ...ROWS[0]!, models: [SPARSE] }]} name="a" value={value} />);
		await openMenu(page, "a");
		await pick(page, "Thinking level…");
		await waitFor(() => assert.ok(rows().includes("high"), "the levels"));
		assert.deepEqual(rows(), ["low", "high", "max"]);
		assert.deepEqual(checked(), ["high"], "medium runs at high");
		await pick(page, "high");
		await waitFor(menuClosed);
		assert.deepEqual(picked, [], "the level shown, picked again");
		await openMenu(page, "a");
		await pick(page, "Thinking level…");
		await waitFor(() => assert.ok(rows().includes("high"), "the levels"));
		assert.deepEqual(rows(), ["low", "high", "max"]);
		await pick(page, "low");
		await waitFor(menuClosed);
		assert.deepEqual(picked, [{ holder: "a", choice: { ...value, thinking: "low" } }]);
	});

	// #13464
	it("offer every level for a model not offered, the choice's own checked", async () => {
		page = await opened();
		page.render(<Holder name="a" value={{ provider: openai, model: SPARSE.model, thinking: "medium" }} />);
		await openMenu(page, "a");
		await pick(page, "Thinking level…");
		await waitFor(() => assert.ok(rows().includes("high"), "the levels"));
		assert.deepEqual(rows(), [...THINKING_LEVELS]);
		assert.deepEqual(checked(), ["medium"]);
	});

	it('list Change model… first for "model", and Thinking level… by its search term', async () => {
		page = await opened();
		page.render(<AddingHolder />);
		await openMenu(page, "a");
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "model");
		await waitFor(() => {
			const shown = rows();
			assert.deepEqual(
				shown.filter((title) => ["Change model…", "Add model…", "Thinking level…"].includes(title)),
				["Change model…", "Add model…", "Thinking level…"],
				shown.join(", "),
			);
		});
	});

	it("say on another plugin's page of the levels that a model doesn't reason, or that there is none", async () => {
		page = await opened();
		page.render(<LevelsHolder value={HAIKU} />);
		await openMenu(page, "levels");
		await pick(page, "Levels");
		await waitFor(() => assert.deepEqual(groups(), ["This model has no thinking levels."]));
		assert.deepEqual(rows(), []);
		await page.user.keyboard("{Escape}");
		await waitFor(menuClosed);
		page.render(<LevelsHolder value={null} />);
		await openMenu(page, "levels");
		await pick(page, "Levels");
		await waitFor(() => assert.deepEqual(groups(), ["No model chosen yet."]));
	});

	it("hand a pick to the holder around the focus, of two", async () => {
		page = await opened();
		page.render(
			<>
				<Holder name="a" value={SONNET} />
				<Holder name="b" value={HAIKU} />
			</>,
		);
		// A, mounted first: the holder around the focus wins over the last mounted one.
		await openMenu(page, "a");
		await pick(page, "Thinking level…");
		await pick(page, "max");
		await waitFor(menuClosed);
		assert.deepEqual(picked, [{ holder: "a", choice: { ...SONNET, thinking: "max" } }]);
	});
});
