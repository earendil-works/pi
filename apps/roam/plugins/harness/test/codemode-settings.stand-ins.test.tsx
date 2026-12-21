// Code mode's page (`codemode-settings.tsx`) on page stand-ins, Pi's code mode and Anna an Editor of it: the Settings
// part shows its switch, then Agents pick their own tools, on unless `manage` is switched off; a
// flip of it switches `manage` alone (`switchTool`). A budget pick changes only the budget.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodemodeKind, DEFAULT_MAX_OUTPUT_TOKENS } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";

import { CodemodeMake } from "../codemode-settings.tsx";

const team = ids.workspace("team");
const pi = ids.workspace("pi");
const codemode = ids.thing("codemode", CodemodeKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A page with Pi's code mode on, switching off `off`, Anna an Editor of it; a flip lands as the value takes it. */
async function open(
	off: "manage"[],
	budget = DEFAULT_MAX_OUTPUT_TOKENS,
	beforeSwitch?: () => Promise<void>,
): Promise<PageStandIns> {
	const enabled = standInValue<boolean>(true);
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
				children: [{ workspace: team, kind: Place.name, name: "Team", makes: [CodemodeKind.name] }],
				things: [{ thing: codemode, kind: CodemodeKind.name, name: "Code mode", ticks: ["read", "edit"] }],
			},
			answers: (call) =>
				call.method === "makeThing" ? { kind: "thing", thing: ids.thing("made", CodemodeKind) } : undefined,
			serve: [
				standIn(CodemodeKind, ({ self }) => ({
					enabled: () => enabled.watch(self),
					maxOutputTokens: () => tokens.watch(self),
					disabled: () => disabled.watch(self),
					switchCodemode: async ({ on }) => {
						await beforeSwitch?.();
						enabled.set(on);
						return on;
					},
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

	it("keeps the other controls available through a pending, refused and retried script switch", async () => {
		const first = Promise.withResolvers<void>();
		let attempts = 0;
		const p = await open([], 12500, async () => {
			if (++attempts === 1) await first.promise;
		});
		p.render(<ThingPart part="Settings" readOnly={false} thing={codemode} workspace={pi} />);
		const scripts = await p.screen.findByRole("switch", { name: /Use tools in scripts/ });
		await p.user.click(scripts);
		try {
			await waitFor(() => assert.ok(scripts.hasAttribute("data-disabled")));
			assert.ok(scripts.hasAttribute("data-checked"));
			assert.notEqual(p.screen.getByRole("combobox").getAttribute("aria-readonly"), "true");
			const manage = p.screen.getByRole("switch", { name: /Agents pick/ });
			assert.equal(manage.hasAttribute("data-disabled"), false);
			await p.user.click(manage);
			await waitFor(() => assert.ok(manage.hasAttribute("data-unchecked")));
		} finally {
			first.reject(new Error("Refused"));
		}
		await waitFor(() => assert.ok(scripts.closest("li")?.nextElementSibling?.querySelector("[data-error-line]")));
		assert.ok(scripts.hasAttribute("data-checked"));
		await p.user.click(scripts);
		await waitFor(() => assert.ok(scripts.hasAttribute("data-unchecked")));
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.equal(p.screen.getByRole("combobox").textContent, "12,500 tokens");
		assert.deepEqual(p.errors, []);
	});

	it("starts Override here with inherited choices and submits checks and the budget only on Make", async () => {
		const p = await open(["manage"], 12500);
		p.render(
			<AddThing
				workspace={team}
				start={{ kind: CodemodeKind.name, overrides: codemode }}
				onAdded={() => {}}
				onClose={() => {}}
			/>,
		);
		const scripts = await p.screen.findByRole("checkbox", { name: "Use tools in scripts" });
		assert.ok(scripts.hasAttribute("data-checked"));
		assert.ok(p.screen.getByRole("checkbox", { name: "Agents pick their own tools" }).hasAttribute("data-unchecked"));
		await p.user.click(scripts);
		const budget = p.screen.getByRole("combobox");
		assert.equal(budget.textContent, "12,500 tokens");
		await p.user.click(budget);
		await p.user.click(await p.screen.findByRole("option", { name: "5,000 tokens" }));
		assert.deepEqual(
			p.log.calls.filter(({ method }) =>
				["configure", "switchTool", "switchCodemode", "makeThing"].includes(method),
			),
			[],
		);
		await p.user.click(p.screen.getByRole("button", { name: "Make" }));
		await waitFor(() =>
			assert.deepEqual(
				p.log.calls
					.filter(({ method }) => method === "makeThing")
					.map(({ args }) => (args as { input: unknown }).input),
				[{ enabled: false, disabled: ["manage"], maxOutputTokens: 5000 }],
			),
		);
		assert.deepEqual(p.errors, []);
	});

	it("starts a Make request with the suggested fields and keeps the other defaults", async () => {
		const p = await open([]);
		p.render(
			<CodemodeMake
				workspace={team}
				blocked={false}
				prefill={{ enabled: false, maxOutputTokens: 12500 }}
				onState={() => {}}
			/>,
		);
		assert.ok(
			(await p.screen.findByRole("checkbox", { name: "Use tools in scripts" })).hasAttribute("data-unchecked"),
		);
		assert.ok(p.screen.getByRole("checkbox", { name: "Agents pick their own tools" }).hasAttribute("data-checked"));
		assert.equal(p.screen.getByRole("combobox").textContent, "12,500 tokens");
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
