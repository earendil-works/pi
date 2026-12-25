// The context tools' page (`switches.tsx`) in a page, over context tools in Team, Anna an Editor there: the Settings part
// shows one switch per tool, "Agents in here can change this" (`manage`) and the search limit. Each switch is on unless
// switched off; a flip of `manage` switches it alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import { type ContextSwitch, ContextToolsKind } from "../contract.ts";

const LIMIT = '[data-context-search-limit] [role="combobox"]';

/** A page with context tools in Team switching off `off`, Anna an Editor there and in Below under it. */
function open(off: ContextSwitch[], limit = 10) {
	return worldPage(
		{
			as: "editor",
			// The harness's page facet contributes to the transcript's registries too (its tool cards), and the transcript's to the preferences'.
			builtIns: ["things", "preferences", "transcript", "harness", "context"],
		},
		async ({ team, thing, place }) => ({
			tools: await thing(ContextToolsKind, "Context tools", team, { disabled: off, searchLimit: limit }),
			below: await place("Below"),
		}),
	);
}

/** Draws the context tools' Settings part. */
const settings = (page: ComponentPage, tools: ThingId) =>
	page.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={page.team} />);

/** Another writer sets the search limit. */
const setLimit = (page: ComponentPage, tools: ThingId, searchLimit: number) =>
	ownerCalls(ContextToolsKind.name, { workspace: page.team, thing: tools }, "configure", { searchLimit });

/** The switch rows as shown: each switch's name, whether it is on. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-context-switch], [data-switch]")].map((each) => [
		each.dataset.contextSwitch ?? each.dataset.switch,
		each.hasAttribute("data-checked"),
	]);

/** Only the open list: the dropdown also mounts hidden items for typeahead. */
async function pick(p: ComponentPage, value: number) {
	await p.user.click(document.querySelector<HTMLElement>(LIMIT)!);
	const item = `[data-open] [data-pick-option="${value}"]`;
	await waitFor(() => assert.ok(document.querySelector(item)));
	await p.user.click(document.querySelector<HTMLElement>(item)!);
}

const calls = (p: ComponentPage, method: string) =>
	p.calls.log.filter((call) => call.method === method).map(({ args }) => args[0]);

describe("the context tools' page", () => {
	it("shows Agents in here can change this after the tool switches, and flips it alone", async () => {
		const { page: p, tools } = await open(["read"]);
		settings(p, tools);
		await waitFor(() => assert.equal(rows().length, 4, "the rows drawn"));
		assert.deepEqual(rows(), [
			["search", true],
			["read", false],
			["handoff", true],
			["manage", true],
		]);
		const manage = document.querySelector<HTMLElement>('[data-switch="manage"]')!;
		assert.match(manage.closest("label")?.textContent ?? "", /^Agents in here can change this/);
		await p.user.click(manage);
		await waitFor(() => assert.deepEqual(rows().at(-1), ["manage", false], "Manage switched off"));
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "manage", on: false }]);
	});

	it("keeps the saved limit through a pending and refused pick, then retries just the limit", async () => {
		const { page: p, tools } = await open(["read"], 7);
		const first = p.calls.hold(ContextToolsKind, "configure");
		settings(p, tools);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		await pick(p, 20);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-readonly"), "true"));
		assert.equal(document.querySelectorAll("[data-context-switch][data-disabled]").length, 0);
		await p.user.click(document.querySelector<HTMLElement>('[data-context-switch="search"]')!);
		await waitFor(() => assert.deepEqual(rows()[0], ["search", false]));
		assert.equal(document.querySelector(LIMIT)?.textContent, "7 results");
		first.refuse(new Error("Refused"));
		await waitFor(() => assert.ok(document.querySelector("[data-context-settings] [data-error-line]")));
		assert.equal(document.querySelector(LIMIT)?.textContent, "7 results");
		await pick(p, 20);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "20 results"));
		assert.ok(document.querySelector("[data-context-settings] [data-error-line]") === null);
		assert.deepEqual(calls(p, "configure"), [{ searchLimit: 20 }, { searchLimit: 20 }]);
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "search", on: false }]);
	});

	it("returns focus to the trigger when another writer replaces the open custom count", async () => {
		const { page: p, tools } = await open([], 7);
		settings(p, tools);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		document.querySelector<HTMLElement>(LIMIT)!.focus();
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-pick-option"), "7"));
		await setLimit(p, tools, 10);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "10 results"));
		await waitFor(() => assert.ok(document.activeElement?.matches(LIMIT)));
		assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-expanded"), "false");
		assert.deepEqual(calls(p, "configure"), []);
	});

	it("never writes the initial preset when another writer replaces an open custom limit", async () => {
		const { page: p, tools } = await open([], 10);
		settings(p, tools);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "10 results"));
		await setLimit(p, tools, 7);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "7 results"));
		document.querySelector<HTMLElement>(LIMIT)!.focus();
		await p.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-pick-option"), "7"));
		await setLimit(p, tools, 8);
		await waitFor(() => assert.ok(document.activeElement?.matches(LIMIT)));
		assert.deepEqual(calls(p, "configure"), [], "reconciling options never writes a preset");
		assert.equal(document.querySelector(LIMIT)?.textContent, "8 results");
	});

	it("losing Edit closes the list and leaves a read-only count", async () => {
		const { page: p, tools } = await open([], 1);
		settings(p, tools);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.textContent, "1 result"));
		await p.user.click(document.querySelector<HTMLElement>(LIMIT)!);
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-expanded"), "true"));
		await p.setRole("viewer");
		await waitFor(() => assert.ok(document.querySelector(LIMIT) === null));
		assert.match(document.querySelector("[data-context-search-limit]")?.textContent ?? "", /1 result$/);
		await p.setRole("editor");
		await waitFor(() => assert.equal(document.querySelector(LIMIT)?.getAttribute("aria-expanded"), "false"));
		assert.deepEqual(calls(p, "configure"), []);
	});

	it("Override here starts from the inherited count and stages both changes until Make", async () => {
		const { page: p, tools, below } = await open(["read"], 7);
		p.render(
			<AddThing
				workspace={below}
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
	});
});
