// The command menu's commands on the session defaults (`defaults-commands.tsx`) in a page, with the commands
// plugin's and the sessions plugin's real page facets, the holder in a command scope of its own: Set current model as
// default applies only while a holder shows a choice (`MakeDefaultCommand`), its page's one pick writing that choice
// into the nearest session defaults (`setFields`, the model alone); none of them is offered where the reader may write
// no defaults; Set default model… (`PlaceDefaultsCommands`) lists the models new sessions there may use (the providers'
// `ModelChoices`, one choice here over the models the server offers) with the defaults' model as the current
// one, a pick writing it; Set default thinking level… offers the levels of the defaults' model (the providers'
// `ThinkingChoices`, one choice for any model), a pick writing the model with that level. At Global (the page hold's handlers, no
// holder's) the defaults' thing is held by Pi's id, never by `""` (a kind reads a thing's workspace as an id: the
// location's write placed it at `""` and was refused), and Set default model…'s page reads the defaults by the
// handler's keys, holding none of them anew. The page names the place whose defaults it changes in a chip, the nearest
// defaults' at first; Backspace takes it away and lists the places whose defaults the reader may write (any, by name or
// path), where it starts for a reader without Edit on the nearest ones; a pick at a place without its own makes them
// there, starting from the values in effect there. The platform is Windows here, so `mod` is Ctrl.

// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ModelInfo, ModelProvider, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CommandScope, componentOf } from "@earendil-works/pi-roam/v1/web";
import { CommandItem } from "@earendil-works/pi-roam/v1/web/commands";
import {
	ModelChoices,
	type ModelChoicesProps,
	ThinkingChoices,
	type ThinkingChoicesProps,
} from "@earendil-works/pi-roam/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { menuClosed, openMenu as openMenuWith, pickRow as pick, menuRows as rows } from "../../../test/command-menu.ts";
import { modelProvider } from "../../../test/component-world.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import { worldPage } from "../../../test/world-page.tsx";

import { FIRST_DEFAULTS, SessionDefaultsKind } from "../contract.ts";
import { MakeDefaultCommand, PlaceDefaultsCommands } from "../contract.web.ts";

/** One model to pick, faux-thinking, checked by its title while it is the value. */
function OneChoice({ models, value, onPick }: ModelChoicesProps) {
	const row = models.find((row) => row.models.some((m) => m.model === "faux-thinking"));
	if (!row) return null;
	const choice: ModelChoice = { provider: row.provider, model: ids.model("faux-thinking"), thinking: "high" };
	return (
		<CommandItem
			onPick={() => onPick(choice)}
			title={value?.model === choice.model ? "faux-thinking (current)" : "faux-thinking"}
		/>
	);
}

/** One thinking level, max, on the value's model, titled by the model and level shown. */
function OneLevel({ value, onPick }: ThinkingChoicesProps) {
	return value === null ? null : (
		<CommandItem onPick={() => onPick({ ...value, thinking: "max" })} title={`${value.model} · max`} />
	);
}

/**
 * A holder showing `value` at Pi (its models `models`: loading by default), with Pi's defaults' commands, in a command
 * scope of its own with a button to focus.
 */
function Holder({
	pi,
	value,
	models,
}: {
	readonly pi: WorkspaceId;
	readonly value: ModelChoice | null;
	readonly models?: readonly ProviderRows[];
}) {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<MakeDefaultCommand models={models} value={value} workspace={pi} />
			<PlaceDefaultsCommands place={pi} />
		</CommandScope>
	);
}

/** Pi's fixed defaults, faux-1, not shared. For a choice of where to write, three places below Pi:
 * Webshop > API, and Hi. Plain places: a real coding project already has fixed defaults of its own. */
async function opened(at: "global" | "places" = "global", access: "viewer" | "editor" = "editor") {
	const result = await worldPage(
		{
			as: at === "places" ? "editor" : access,
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			components: [componentOf(ModelChoices, OneChoice), componentOf(ThinkingChoices, OneLevel)],
		},
		async ({ pi, team, person, place, things, role }) => {
			await role(pi, "editor");
			const provider = ids.thing(await modelProvider(pi, person, "Anthropic"), ModelProvider);
			const choice: ModelChoice = { provider, model: ids.model("faux-thinking"), thinking: "high" };
			const initial: ModelChoice = { provider, model: ids.model("faux-1"), thinking: "low" };
			const defaults = (await things.placesIn(pi)).find((row) => row.kind === SessionDefaultsKind.name)!.thing;
			const atPi = { ...FIRST_DEFAULTS, model: initial, shared: false };
			await ownerCalls(SessionDefaultsKind.name, { workspace: pi, thing: defaults }, "setFields", atPi);
			if (at === "places") {
				await things.renameWorkspace({ workspace: team, name: "Webshop" });
				await place("API", team);
				await role(await place("Hi", pi), "editor");
			}
			if (access === "viewer") await role(pi, "viewer");
			return { provider, choice, initial, defaults, atPi };
		},
	);
	if (at === "places")
		result.page.render(
			<CommandScope>
				<button data-holder="" type="button" />
				<PlaceDefaultsCommands place={result.page.team} />
			</CommandScope>,
		);
	return result;
}

/** The field's own chips (a page's own, not its pages'), by their labels. */
function ownChips(): readonly string[] {
	return Array.from(document.querySelectorAll('[data-command-menu] [data-command-chip="own"]'), (chip) =>
		String(chip.textContent),
	);
}

/** The text of the menu's row titled `title`: its title and hint. */
function rowText(title: string): string {
	return String(document.querySelector(`[data-command-menu] [data-command-row="${title}"]`)?.textContent);
}

/** Backspace in the menu's field, once it has the focus (the dialog moves it there as it opens). */
async function backspace(at: ComponentPage): Promise<void> {
	await waitFor(() => assert.equal(document.activeElement?.tagName, "INPUT", "the menu's field focused"));
	await at.user.keyboard("{Backspace}");
}

/** Puts the focus in the holder, then opens the menu, once it offers `title`. */
async function openMenu(page: ComponentPage, title?: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-holder]") !== null, "the holder"));
	document.querySelector<HTMLElement>("[data-holder]")?.focus();
	await page.loaded();
	await openMenuWith(page, title);
}

/** The page's holds of the defaults: their thing's, and their lists'. */
function defaultsHolds(
	page: ComponentPage,
	from = 0,
): readonly { readonly contract: string; readonly params: unknown }[] {
	return page.frames
		.holds()
		.slice(from)
		.filter(
			({ contract, params }) =>
				contract === SessionDefaultsKind.name ||
				(contract === "pi.things.things-list" && params.includes(SessionDefaultsKind.name)),
		)
		.map(({ contract, params }) => ({ contract, params: JSON.parse(params) }));
}

/** The model each `setFields` the page made wrote. */
function written(page: ComponentPage): readonly unknown[] {
	return page.calls.log.flatMap(({ method, params, args }) =>
		method === "setFields" ? [{ params, args: args[0] }] : [],
	);
}

describe("the commands on the session defaults", () => {
	onPlatform("Win32");

	it("Set current model as default applies only while a holder shows a choice", async () => {
		const { page } = await opened();
		page.render(<Holder pi={page.pi} value={null} />);
		await openMenu(page, "Set default model…");
		assert.ok(!rows().includes("Set current model as default"), rows().join(", "));
	});

	it("Set current model as default writes the holder's choice into the nearest defaults", async () => {
		const { page, choice, defaults } = await opened();
		page.render(<Holder pi={page.pi} value={choice} />);
		await openMenu(page, "Set current model as default");
		await pick(page, "Set current model as default");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-group]")?.textContent,
				"Default for new sessions herefaux-thinking · high",
			),
		);
		await pick(page, "faux-thinking · high");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(written(page), [
				{ params: { workspace: page.pi, thing: defaults }, args: { model: choice } },
			]),
		);
	});

	it("Set current model as default names the level the model runs at, and writes the choice's own", async () => {
		const { page, choice, defaults, provider } = await opened();
		// #13464: a model without medium runs it at high.
		const value: ModelChoice = { ...choice, thinking: "medium" };
		const sonnet: ModelInfo = {
			model: choice.model,
			name: "Sonnet",
			reasoning: true,
			thinkingLevels: ["low", "high", "max"],
			contextWindow: 1000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		};
		const models = [{ provider, name: "Anthropic", providerName: "Anthropic", models: [sonnet] }];
		page.render(<Holder pi={page.pi} models={models} value={value} />);
		await openMenu(page, "Set current model as default");
		await pick(page, "Set current model as default");
		await pick(page, "Sonnet · high");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(written(page).length, 1));
		assert.deepEqual(written(page), [{ params: { workspace: page.pi, thing: defaults }, args: { model: value } }]);
	});

	it("offers none of them where the reader may write no defaults", async () => {
		const { page, choice } = await opened("global", "viewer");
		page.render(<Holder pi={page.pi} value={choice} />);
		await openMenu(page, "Restore session…");
		for (const title of [
			"Set current model as default",
			"Set default model…",
			"Set default thinking level…",
			"Change default location…",
		])
			assert.ok(!rows().includes(title), rows().join(", "));
	});

	it("Set default model… offers the models with the defaults' one current, a pick writing it", async () => {
		const { page, choice, defaults } = await opened();
		page.render(<Holder pi={page.pi} value={null} />);
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		// faux-1 is the defaults' model: the one choice isn't it.
		await pick(page, "faux-thinking");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(written(page), [
				{ params: { workspace: page.pi, thing: defaults }, args: { model: choice } },
			]),
		);
	});

	it("Set default thinking level… offers the levels of the defaults' model, a pick writing the model with it", async () => {
		const { page, defaults, initial } = await opened();
		page.render(<Holder pi={page.pi} value={null} />);
		await openMenu(page, "Set default thinking level…");
		await pick(page, "Set default thinking level…");
		await pick(page, "faux-1 · max");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(written(page), [
				{ params: { workspace: page.pi, thing: defaults }, args: { model: { ...initial, thinking: "max" } } },
			]),
		);
	});

	it("Set default model… names the nearest defaults' place in a chip; Backspace lists every place to write", async () => {
		const { page } = await opened("places");
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		await waitFor(() => assert.deepEqual(ownChips(), ["Global"], "the nearest defaults live at Pi"));
		await waitFor(() => assert.ok(rows().includes("faux-thinking"), rows().join(", ")));
		await backspace(page);
		await waitFor(() => assert.deepEqual(rows(), ["Global", "Hi", "Webshop", "API"], "Global first, then by path"));
		assert.deepEqual(ownChips(), []);
		assert.equal(rowText("API"), "APIWebshop", "the path above it its hint");
		await page.user.keyboard("hi");
		await waitFor(() => assert.deepEqual(rows(), ["Hi"], "any place by its name"));
	});

	it("a pick at a place without its own defaults makes them there from the values in effect", async () => {
		const { page, choice, atPi } = await opened("places");
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		await waitFor(() => assert.deepEqual(ownChips(), ["Global"]));
		await backspace(page);
		await pick(page, "Webshop");
		await waitFor(() => assert.deepEqual(ownChips(), ["Webshop"]));
		await pick(page, "faux-thinking");
		await waitFor(menuClosed);
		const made = () =>
			page.calls.log.flatMap(({ method, params, args }) =>
				method === "makeThing" ? [{ params, args: args[0] }] : [],
			);
		await waitFor(() =>
			assert.deepEqual(made(), [
				{
					params: { workspace: page.team },
					args: {
						kind: SessionDefaultsKind.name,
						name: "Session defaults",
						input: { defaults: { ...atPi, model: choice } },
					},
				},
			]),
		);
		assert.deepEqual(written(page), [], "Pi's defaults unchanged");
	});

	it("without Edit on the nearest defaults, Set default model… opens on the places the reader may write", async () => {
		const { page } = await opened("places", "viewer");
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		await waitFor(() => assert.deepEqual(rows(), ["Hi", "Webshop", "API"], "Global not among them"));
		assert.deepEqual(ownChips(), []);
		await pick(page, "Webshop");
		await waitFor(() => assert.deepEqual(ownChips(), ["Webshop"]));
		await pick(page, "faux-thinking");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.flatMap(({ method, params }) => (method === "makeThing" ? [params] : [])),
				[{ workspace: page.team }],
			),
		);
	});

	it("Global's defaults thing is held by Pi's id, never by \"\"", async () => {
		const { page, defaults } = await opened();
		page.render(<button data-holder="" type="button" />);
		await openMenu(page, "Change default location…");
		const things = defaultsHolds(page).filter(({ contract }) => contract === SessionDefaultsKind.name);
		assert.ok(things.length > 0, "the defaults' thing held");
		for (const { params } of things)
			assert.deepEqual(params, { workspace: page.pi, thing: defaults }, "the defaults' thing by Pi's id");
	});

	it("Global's Set default model… holds none of the defaults anew", async () => {
		const { page } = await opened();
		page.render(<button data-holder="" type="button" />);
		await openMenu(page, "Set default model…");
		const before = page.frames.holds().length;
		await pick(page, "Set default model…");
		await waitFor(() => assert.ok(rows().includes("faux-thinking"), rows().join(", ")));
		assert.deepEqual(defaultsHolds(page, before), [], "the page reads the defaults by the handler's keys");
	});
});
