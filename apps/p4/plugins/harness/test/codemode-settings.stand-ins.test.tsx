// Code mode's page (`codemode-settings.tsx`) on page stand-ins, Pi's code mode and Anna an Editor of it: the Settings
// part shows its switch, then Agents pick their own tools, on unless `manage` is switched off; a
// flip of it switches `manage` alone (`switchTool`). A budget pick changes only the budget.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { CodemodeKind, DEFAULT_MAX_OUTPUT_TOKENS } from "@earendil-works/p4/v1/harness";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { ThingPart } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";

const pi = ids.workspace("pi");
const codemode = ids.thing("codemode", CodemodeKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A page with Pi's code mode on, switching off `off`, Anna an Editor of it; a flip lands as the value takes it. */
async function open(off: "manage"[], budget = DEFAULT_MAX_OUTPUT_TOKENS): Promise<PageStandIns> {
	const disabled = standInValue<"manage"[]>(off);
	const tokens = standInValue<number>(budget);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			// The harness's page facet contributes to the transcript's registries too (its tool cards), and the transcript's to the preferences'.
			builtIns: ["things", "preferences", "transcript", "harness"],
			viewport: DESKTOP,
			kinds: [CodemodeKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: codemode, kind: CodemodeKind.name, name: "Code mode", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(CodemodeKind, ({ self }) => ({
					enabled: () => standInValue(true).watch(self),
					maxOutputTokens: () => tokens.watch(self),
					disabled: () => disabled.watch(self),
					switchCodemode: async ({ on }) => on,
					configure: async ({ maxOutputTokens }) => {
						if (maxOutputTokens !== undefined) tokens.set(maxOutputTokens);
						return { maxOutputTokens: tokens.value };
					},
					switchTool: async ({ tool, on }) => {
						disabled.set(on ? disabled.value.filter((each) => each !== tool) : [...disabled.value, tool]);
						return disabled.value;
					},
				})),
			],
		},
		context,
	);
	return page;
}

/** The rows inside the switches' list, in the order shown, by their marks. */
const rows = () =>
	[
		...document.querySelectorAll<HTMLElement>(
			"[data-codemode-rows] :is([data-codemode-switch], [data-codemode-budget], [data-switch])",
		),
	].map((each) => each.dataset.switch ?? (each.hasAttribute("data-codemode-switch") ? "codemode" : "budget"));

describe("code mode's page on stand-ins", () => {
	it("shows Agents pick their own tools last among switches, on unless `manage` is off, and flips `manage` alone", async () => {
		const p = await open([]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={codemode} workspace={pi} />);
		await waitFor(() => assert.ok(document.querySelector('[data-switch="manage"]'), "the manage row drawn"));
		const manage = document.querySelector<HTMLElement>('[data-switch="manage"]')!;
		assert.equal(manage.closest("label")?.textContent?.startsWith("Agents pick their own tools"), true);
		assert.equal(manage.hasAttribute("data-checked"), true);
		assert.deepEqual(rows(), ["codemode", "manage", "budget"], "both switches before the budget");
		await p.user.click(manage);
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-switch="manage"]')?.hasAttribute("data-checked"),
				false,
				"Manage switched off",
			),
		);
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "switchTool").map((call) => call.args),
			[{ tool: "manage", on: false }],
		);
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "switchCodemode"),
			[],
			"code mode's own switch untouched",
		);
		assert.deepEqual(p.errors, []);
	});

	it("offers a custom budget in order and writes just the picked budget", async () => {
		const p = await open(["manage"], 12500);
		p.render(<ThingPart part="Settings" readOnly={false} thing={codemode} workspace={pi} />);
		const trigger = '[data-codemode-budget] [role="combobox"]';
		await waitFor(() => assert.equal(document.querySelector(trigger)?.textContent, "12,500 tokens"));
		await p.user.click(document.querySelector<HTMLElement>(trigger)!);
		const options = "[data-open] [data-pick-option]";
		await waitFor(() => assert.ok(document.querySelector(options)));
		assert.deepEqual(
			Array.from(document.querySelectorAll<HTMLElement>(options), (item) => Number(item.dataset.pickOption)),
			[2000, 5000, 10000, 12500, 20000, 50000],
			"the custom budget stays in numerical order",
		);
		assert.equal(document.querySelector(`${options}[aria-selected=true]`)?.getAttribute("data-pick-option"), "12500");
		await p.user.click(document.querySelector<HTMLElement>('[data-open] [data-pick-option="20000"]')!);
		await waitFor(() => assert.equal(document.querySelector(trigger)?.textContent, "20,000 tokens"));
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "configure").map((call) => call.args),
			[{ maxOutputTokens: 20000 }],
		);
		assert.equal(document.querySelector('[data-switch="manage"]')?.hasAttribute("data-checked"), false);
		assert.deepEqual(p.errors, []);
	});
});
