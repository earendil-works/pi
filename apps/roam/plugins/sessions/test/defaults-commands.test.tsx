// The command menu's commands on the session defaults (`defaults-commands.tsx`) on page stand-ins, with the commands
// plugin's and the sessions plugin's real page facets, the holder in a command scope of its own: Set current model as
// default applies only while a holder shows a choice (`MakeDefaultCommand`), its page's one pick writing that choice
// into the nearest session defaults (`setFields`, the model alone); none of them is offered where the reader may write
// no defaults; Set default model… (`PlaceDefaultsCommands`) lists the models new sessions there may use (the providers'
// `ModelChoices`, a stand-in here: its own tests are the providers plugin's) with the defaults' model as the current
// one, a pick writing it; Set default thinking level… offers the levels of the defaults' model (the providers'
// `ThinkingChoices`, a stand-in too), a pick writing the model with that level. At Global (the page hold's handlers, no
// holder's) the defaults' thing is held by Pi's id, never by `""` (a kind reads a thing's workspace as an id: the
// location's write placed it at `""` and was refused), and Set default model…'s page reads the defaults by the
// handler's keys, holding none of them anew. The page names the place whose defaults it changes in a chip, the nearest
// defaults' at first; Backspace takes it away and lists the places whose defaults the reader may write (any, by name or
// path), where it starts for a reader without Edit on the nearest ones; a pick at a place without its own makes them
// there, starting from the values in effect there. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ModelInfo, ModelProvider, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { CommandScope, componentOf } from "@earendil-works/pi-roam/v1/web";
import { CommandItem } from "@earendil-works/pi-roam/v1/web/commands";
import {
	ModelChoices,
	type ModelChoicesProps,
	ThinkingChoices,
	type ThinkingChoicesProps,
} from "@earendil-works/pi-roam/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import {
	menuClosed,
	openMenu as openMenuWith,
	pickRow as pick,
	piKeysStandIn,
	menuRows as rows,
} from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { sessionModelsStandIn } from "../../../test/session-models-stand-in.ts";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "../contract.ts";
import { MakeDefaultCommand, PlaceDefaultsCommands } from "../contract.web.ts";

const PI = ids.workspace("pi");
const PROJECT = ids.workspace("webshop");
const PROJECT_KIND = ids.kind("pi.coding.project");
const DEFAULTS = ids.thing("defaults", SessionDefaultsKind);
const provider = ids.thing("anthropic", ModelProvider);
const SONNET: ModelChoice = { provider, model: ids.model("sonnet"), thinking: "high" };
const HAIKU: ModelChoice = { provider, model: ids.model("haiku"), thinking: "low" };

/** The model choices' stand-in: one choice, Sonnet, checked by its title while it is the value. */
function OneChoice({ value, onPick }: ModelChoicesProps) {
	return (
		<CommandItem
			onPick={() => onPick(SONNET)}
			title={value?.model === SONNET.model ? "sonnet (current)" : "sonnet"}
		/>
	);
}

/** The thinking levels' stand-in: one level, max, on the value's model, titled by the model and level shown. */
function OneLevel({ value, onPick }: ThinkingChoicesProps) {
	return value === null ? null : (
		<CommandItem onPick={() => onPick({ ...value, thinking: "max" })} title={`${value.model} · max`} />
	);
}

/**
 * A holder showing `value` at Pi (its models `models`: loading by default), with Pi's defaults' commands, in a command
 * scope of its own with a button to focus.
 */
function Holder({ value, models }: { readonly value: ModelChoice | null; readonly models?: readonly ProviderRows[] }) {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<MakeDefaultCommand models={models} value={value} workspace={PI} />
			<PlaceDefaultsCommands place={PI} />
		</CommandScope>
	);
}

/** The page at Pi, its defaults' model Haiku, the reader with `ticks` on them. */
function opened(ticks: readonly string[] = ["read", "edit"]): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: DEFAULTS, kind: SessionDefaultsKind.name, name: "Defaults", ticks }],
			},
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			components: [componentOf(ModelChoices, OneChoice), componentOf(ThinkingChoices, OneLevel)],
			serve: [
				piKeysStandIn(),
				// None listed: the choices are a stand-in's.
				sessionModelsStandIn([]),
				standIn(SessionDefaultsKind, ({ answer }) => ({
					defaults: () => constant({ ...FIRST_DEFAULTS, model: HAIKU }),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
			],
			answers: ({ method }) => (method === "setFields" ? { ...FIRST_DEFAULTS, model: SONNET } : undefined),
		},
		context,
	);
}

/** The defaults at Pi as their stand-in serves them: Haiku, not shared. */
const AT_PI = { ...FIRST_DEFAULTS, model: HAIKU, shared: false };

/**
 * The page at a project below Pi, whose defaults (Haiku, not shared) are the nearest there, with a holder at the
 * project; the reader may make defaults at the projects, and at Pi with `atPi` (by default Edit there too).
 */
async function openedAtProject(
	atPi: { readonly ticks: readonly string[]; readonly makes: boolean } = EDITOR,
): Promise<PageStandIns> {
	const at = await pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				role: "admin",
				makes: atPi.makes ? [SessionDefaultsKind.name] : [],
				things: [{ thing: DEFAULTS, kind: SessionDefaultsKind.name, name: "Defaults", ticks: atPi.ticks }],
				children: [
					{
						workspace: PROJECT,
						kind: PROJECT_KIND,
						name: "Webshop",
						makes: [SessionDefaultsKind.name],
						children: [
							{
								workspace: ids.workspace("api"),
								kind: PROJECT_KIND,
								name: "API",
								makes: [SessionDefaultsKind.name],
							},
						],
					},
					{ workspace: ids.workspace("hi"), kind: PROJECT_KIND, name: "Hi", makes: [SessionDefaultsKind.name] },
				],
			},
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			components: [componentOf(ModelChoices, OneChoice), componentOf(ThinkingChoices, OneLevel)],
			serve: [
				piKeysStandIn(),
				// None listed: the choices are a stand-in's.
				sessionModelsStandIn([]),
				standIn(SessionDefaultsKind, ({ answer }) => ({
					defaults: () => constant(AT_PI),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
			],
			answers: ({ method }) =>
				method === "makeThing" ? { thing: ids.thing("made", SessionDefaultsKind) } : undefined,
		},
		context,
	);
	at.render(
		<CommandScope>
			<button data-holder="" type="button" />
			<PlaceDefaultsCommands place={PROJECT} />
		</CommandScope>,
	);
	return at;
}

/** Pi as an Editor there has it: Edit on its defaults, and Make of them. */
const EDITOR = { ticks: ["read", "edit"], makes: true } as const;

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
async function backspace(at: PageStandIns): Promise<void> {
	await waitFor(() => assert.equal(document.activeElement?.tagName, "INPUT", "the menu's field focused"));
	await at.user.keyboard("{Backspace}");
}

/** Puts the focus in the holder, then opens the menu, once it offers `title`. */
async function openMenu(page: PageStandIns, title?: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-holder]") !== null, "the holder"));
	document.querySelector<HTMLElement>("[data-holder]")?.focus();
	await openMenuWith(page, title);
}

/** The page's holds of the defaults: their thing's, and their lists'. */
function defaultsHolds(
	page: PageStandIns,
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
function written(page: PageStandIns): readonly unknown[] {
	return page.log.calls.flatMap(({ method, params, args }) =>
		method === "setFields" ? [{ thing: params.thing, args }] : [],
	);
}

describe("the commands on the session defaults", () => {
	let page: PageStandIns | undefined;
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("Set current model as default applies only while a holder shows a choice", async () => {
		page = await opened();
		page.render(<Holder value={null} />);
		await openMenu(page, "Set default model…");
		assert.ok(!rows().includes("Set current model as default"), rows().join(", "));
	});

	it("Set current model as default writes the holder's choice into the nearest defaults", async () => {
		page = await opened();
		page.render(<Holder value={SONNET} />);
		await openMenu(page, "Set current model as default");
		await pick(page, "Set current model as default");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-group]")?.textContent,
				"Default for new sessions heresonnet · high",
			),
		);
		await pick(page, "sonnet · high");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page!), [{ thing: DEFAULTS, args: { model: SONNET } }]));
	});

	it("Set current model as default names the level the model runs at, and writes the choice's own", async () => {
		page = await opened();
		// #13464: a model without medium runs it at high.
		const value: ModelChoice = { ...SONNET, thinking: "medium" };
		const sonnet: ModelInfo = {
			model: SONNET.model,
			name: "Sonnet",
			reasoning: true,
			thinkingLevels: ["low", "high", "max"],
			contextWindow: 1000,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		};
		const models = [{ provider, name: "Anthropic", providerName: "Anthropic", models: [sonnet] }];
		page.render(<Holder models={models} value={value} />);
		await openMenu(page, "Set current model as default");
		await pick(page, "Set current model as default");
		await pick(page, "Sonnet · high");
		await waitFor(menuClosed);
		await waitFor(() => assert.equal(written(page!).length, 1));
		assert.deepEqual(written(page), [{ thing: DEFAULTS, args: { model: value } }]);
	});

	it("offers none of them where the reader may write no defaults", async () => {
		page = await opened(["read"]);
		page.render(<Holder value={SONNET} />);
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
		page = await opened();
		page.render(<Holder value={null} />);
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		// Haiku is the defaults' model: the stand-in's one choice isn't it.
		await pick(page, "sonnet");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page!), [{ thing: DEFAULTS, args: { model: SONNET } }]));
	});

	it("Set default thinking level… offers the levels of the defaults' model, a pick writing the model with it", async () => {
		page = await opened();
		page.render(<Holder value={null} />);
		await openMenu(page, "Set default thinking level…");
		await pick(page, "Set default thinking level…");
		await pick(page, "haiku · max");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(written(page!), [{ thing: DEFAULTS, args: { model: { ...HAIKU, thinking: "max" } } }]),
		);
	});

	it("Set default model… names the nearest defaults' place in a chip; Backspace lists every place to write", async () => {
		page = await openedAtProject();
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		await waitFor(() => assert.deepEqual(ownChips(), ["Global"], "the nearest defaults live at Pi"));
		await waitFor(() => assert.ok(rows().includes("sonnet"), rows().join(", ")));
		await backspace(page);
		await waitFor(() => assert.deepEqual(rows(), ["Global", "Hi", "Webshop", "API"], "Global first, then by path"));
		assert.deepEqual(ownChips(), []);
		assert.equal(rowText("API"), "APIWebshop", "the path above it its hint");
		await page.user.keyboard("hi");
		await waitFor(() => assert.deepEqual(rows(), ["Hi"], "any place by its name"));
	});

	it("a pick at a place without its own defaults makes them there from the values in effect", async () => {
		page = await openedAtProject();
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		await waitFor(() => assert.deepEqual(ownChips(), ["Global"]));
		await backspace(page);
		await pick(page, "Webshop");
		await waitFor(() => assert.deepEqual(ownChips(), ["Webshop"]));
		await pick(page, "sonnet");
		await waitFor(menuClosed);
		const made = () =>
			page!.log.calls.flatMap(({ method, params, args }) => (method === "makeThing" ? [{ params, args }] : []));
		await waitFor(() =>
			assert.deepEqual(made(), [
				{
					params: { workspace: PROJECT },
					args: {
						kind: SessionDefaultsKind.name,
						name: "Session defaults",
						input: { defaults: { ...AT_PI, model: SONNET } },
					},
				},
			]),
		);
		assert.deepEqual(written(page), [], "Pi's defaults unchanged");
	});

	it("without Edit on the nearest defaults, Set default model… opens on the places the reader may write", async () => {
		page = await openedAtProject({ ticks: ["read"], makes: false });
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		await waitFor(() => assert.deepEqual(rows(), ["Hi", "Webshop", "API"], "Global not among them"));
		assert.deepEqual(ownChips(), []);
		await pick(page, "Webshop");
		await waitFor(() => assert.deepEqual(ownChips(), ["Webshop"]));
		await pick(page, "sonnet");
		await waitFor(menuClosed);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.flatMap(({ method, params }) => (method === "makeThing" ? [params] : [])),
				[{ workspace: PROJECT }],
			),
		);
	});

	it("Global's defaults thing is held by Pi's id, never by \"\"", async () => {
		page = await opened();
		page.render(<button data-holder="" type="button" />);
		await openMenu(page, "Change default location…");
		const things = defaultsHolds(page).filter(({ contract }) => contract === SessionDefaultsKind.name);
		assert.ok(things.length > 0, "the defaults' thing held");
		for (const { params } of things)
			assert.deepEqual(params, { workspace: PI, thing: DEFAULTS }, "the defaults' thing by Pi's id");
	});

	it("Global's Set default model… holds none of the defaults anew", async () => {
		page = await opened();
		page.render(<button data-holder="" type="button" />);
		await openMenu(page, "Set default model…");
		const before = page.frames.holds().length;
		await pick(page, "Set default model…");
		await waitFor(() => assert.ok(rows().includes("sonnet"), rows().join(", ")));
		assert.deepEqual(defaultsHolds(page, before), [], "the page reads the defaults by the handler's keys");
	});
});
