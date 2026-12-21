// The context tools' page (`switches.tsx`) on page stand-ins, Pi's context tools and Anna an Editor of them: the
// Settings part shows one switch per tool, "Agents pick their own tools" (`manage`) and the search limit. Each switch is on
// unless switched off; a flip of `manage` switches it alone.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ContextSwitch, ContextToolsKind } from "../contract.ts";

const pi = ids.workspace("pi");
const tools = ids.thing("context", ContextToolsKind);

const team = ids.workspace("team");
const LIMIT = '[data-context-search-limit] [role="combobox"]';

let searchLimit: ReturnType<typeof standInValue<number>>;
let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A page with Pi's context tools switching off `off`, Anna an Editor of them; a flip lands as the value takes it. */
async function open(off: ContextSwitch[], limit = 10, beforeConfigure?: () => Promise<void>): Promise<PageStandIns> {
	const disabled = standInValue<ContextSwitch[]>(off);
	searchLimit = standInValue<number>(limit);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			// The harness's page facet contributes to the transcript's registries too (its tool cards), and the transcript's to the preferences'.
			builtIns: ["things", "preferences", "transcript", "harness", "context"],
			viewport: DESKTOP,
			kinds: [ContextToolsKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [{ workspace: team, kind: Place.name, name: "Team", makes: [ContextToolsKind.name] }],
				things: [{ thing: tools, kind: ContextToolsKind.name, name: "Context tools", ticks: ["read", "edit"] }],
			},
			answers: (call) =>
				call.method === "makeThing" ? { kind: "thing", thing: ids.thing("made", ContextToolsKind) } : undefined,
			serve: [
				standIn(ContextToolsKind, ({ self }) => ({
					disabled: () => disabled.watch(self),
					searchLimit: () => searchLimit.watch(self),
					switchTool: async ({ tool, on }) => {
						disabled.set(on ? disabled.value.filter((each) => each !== tool) : [...disabled.value, tool]);
						return disabled.value;
					},
					configure: async (change) => {
						await beforeConfigure?.();
						searchLimit.set(change.searchLimit ?? searchLimit.value);
						return { searchLimit: searchLimit.value };
					},
				})),
			],
		},
		context,
	);
	return page;
}

/** The switch rows as shown: each switch's name, whether it is on. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-context-switch], [data-switch]")].map((each) => [
		each.dataset.contextSwitch ?? each.dataset.switch,
		each.hasAttribute("data-checked"),
	]);

/** Only the open list: the dropdown also mounts hidden items for typeahead. */
async function pick(p: PageStandIns, value: number) {
	await p.user.click(document.querySelector<HTMLElement>(LIMIT)!);
	const item = `[data-open] [data-pick-option="${value}"]`;
	await waitFor(() => assert.ok(document.querySelector(item)));
	await p.user.click(document.querySelector<HTMLElement>(item)!);
}

const calls = (p: PageStandIns, method: string) =>
	p.log.calls.filter((call) => call.method === method).map((call) => call.args);

describe("the context tools' page on stand-ins", () => {
	it("shows Agents pick their own tools after the tool switches, and flips it alone", async () => {
		const p = await open(["read"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={pi} />);
		await waitFor(() => assert.equal(rows().length, 4, "the rows drawn"));
		assert.deepEqual(rows(), [
			["search", true],
			["read", false],
			["handoff", true],
			["manage", true],
		]);
		const manage = document.querySelector<HTMLElement>('[data-switch="manage"]')!;
		assert.match(manage.closest("label")?.textContent ?? "", /^Agents pick their own tools/);
		await p.user.click(manage);
		await waitFor(() => assert.deepEqual(rows().at(-1), ["manage", false], "Manage switched off"));
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "manage", on: false }]);
		assert.deepEqual(p.errors, []);
	});

	it("keeps the saved limit through a pending and refused pick, then retries just the limit", async () => {
		const first = Promise.withResolvers<void>();
		let attempts = 0;
		const p = await open(["read"], 7, async () => {
			if (++attempts === 1) await first.promise;
		});
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		await pick(p, 20);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-readonly"), "true"));
		assert.equal(document.querySelectorAll("[data-context-switch][data-disabled]").length, 0);
		await p.user.click(document.querySelector<HTMLElement>('[data-context-switch="search"]')!);
		await waitFor(() => assert.deepEqual(rows()[0], ["search", false]));
		assert.equal(document.querySelector(LIMIT)?.textContent, "7 results");
		first.reject(new Error("Refused"));
		await waitFor(() => assert.ok(document.querySelector("[data-context-settings] [data-error-line]")));
		assert.equal(document.querySelector(LIMIT)?.textContent, "7 results");
		await pick(p, 20);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "20 results"));
		assert.ok(document.querySelector("[data-context-settings] [data-error-line]") === null);
		assert.deepEqual(calls(p, "configure"), [{ searchLimit: 20 }, { searchLimit: 20 }]);
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "search", on: false }]);
		assert.deepEqual(p.errors, []);
	});

	it("returns focus to the trigger when another writer replaces the open custom count", async () => {
		const p = await open([], 7);
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		document.querySelector<HTMLElement>(LIMIT)!.focus();
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-pick-option"), "7"));
		searchLimit.set(10);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "10 results"));
		await waitFor(() => assert.ok(document.activeElement?.matches(LIMIT)));
		assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-expanded"), "false");
		assert.deepEqual(calls(p, "configure"), []);
		assert.deepEqual(p.errors, []);
	});

	it("never writes the initial preset when another writer replaces an open custom limit", async () => {
		const p = await open([], 10);
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "10 results"));
		searchLimit.set(7);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		document.querySelector<HTMLElement>(LIMIT)!.focus();
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-pick-option"), "7"));
		searchLimit.set(8);
		await waitFor(() => assert.ok(document.activeElement?.matches(LIMIT)));
		assert.deepEqual(calls(p, "configure"), [], "reconciling options never writes a preset");
		assert.equal(document.querySelector(LIMIT)?.textContent, "8 results");
		assert.deepEqual(p.errors, []);
	});

	it("losing Edit closes the list and leaves a read-only count", async () => {
		const p = await open([], 1);
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "1 result"));
		await p.user.click(document.querySelector<HTMLElement>(LIMIT)!);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-expanded"), "true"));
		p.behavior.setTicks(tools, ["read"]);
		await waitFor(() => assert.ok(document.querySelector(LIMIT) === null));
		assert.match(document.querySelector("[data-context-search-limit]")?.textContent ?? "", /1 result$/);
		p.behavior.setTicks(tools, ["read", "edit"]);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-expanded"), "false"));
		assert.deepEqual(calls(p, "configure"), []);
		assert.deepEqual(p.errors, []);
	});

	it("Override here starts from the inherited count and stages both changes until Make", async () => {
		const p = await open(["read"], 7);
		p.render(
			<AddThing
				workspace={team}
				start={{ kind: ContextToolsKind.name, overrides: tools }}
				onAdded={() => {}}
				onClose={() => {}}
			/>,
		);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		await pick(p, 5);
		await p.user.click(document.querySelector<HTMLElement>('[data-context-switch="search"][role="checkbox"]')!);
		assert.deepEqual(calls(p, "configure"), []);
		assert.deepEqual(calls(p, "switchTool"), []);
		assert.deepEqual(calls(p, "makeThing"), []);
		await p.user.click(document.querySelector<HTMLElement>("[data-things-make-go]")!);
		await waitFor(() => assert.equal(calls(p, "makeThing").length, 1));
		assert.deepEqual((calls(p, "makeThing")[0] as { readonly input: unknown }).input, {
			disabled: ["read", "search"],
			searchLimit: 5,
		});
		assert.deepEqual(p.errors, []);
	});
});
