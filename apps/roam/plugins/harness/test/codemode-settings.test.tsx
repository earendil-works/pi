// Code mode's page (`codemode-settings.tsx`) in a page of its own on the real server, a place's code mode and an
// Editor of it: the Settings part shows its switch, then Agents in here can change this, on unless `manage` is switched off; a
// flip of it switches `manage` alone (`switchTool`). A budget pick changes only the budget.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { CodemodeKind } from "@earendil-works/pi-roam/v1/harness";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { present, worldPage } from "../../../test/world-page.tsx";
import { CodemodeMake } from "../codemode-settings.tsx";

/** An Editor of Team's page: Team's code mode, made with `input`, and a place below it, where it comes down to. */
async function open(input: { readonly disabled?: readonly "manage"[]; readonly maxOutputTokens?: number } = {}) {
	const { page, thing, below } = await worldPage(
		// The harness's page facet contributes to the transcript's registries too (its tool cards), and the transcript's to
		// the preferences'.
		{ builtIns: ["things", "preferences", "transcript", "harness"] },
		async ({ thing, place, team }) => ({
			thing: (await thing(CodemodeKind, "Code mode", team, input)) as ThingId,
			below: await place("Below"),
		}),
	);
	return { p: page, at: { workspace: page.team, thing }, below };
}

/** The rows inside the switches' list, in the order shown, by their marks. */
const rows = () =>
	[
		...document.querySelectorAll<HTMLElement>(
			"[data-codemode-rows] :is([data-codemode-switch], [data-codemode-budget], [data-switch])",
		),
	].map((each) => each.dataset.switch ?? (each.hasAttribute("data-codemode-switch") ? "codemode" : "budget"));

describe("code mode's page", () => {
	it("shows Agents in here can change this last among switches, on unless `manage` is off, and flips `manage` alone", async () => {
		const { p, at } = await open();
		p.render(<ThingPart part="Settings" readOnly={false} {...at} />);
		const manage = await present('[data-switch="manage"]');
		assert.equal(manage.closest("label")?.textContent?.startsWith("Agents in here can change this"), true);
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
			p.calls.log.filter((call) => call.method === "switchTool").map(({ args }) => args[0]),
			[{ tool: "manage", on: false }],
		);
		assert.deepEqual(
			p.calls.log.filter((call) => call.method === "switchCodemode"),
			[],
			"code mode's own switch untouched",
		);
	});

	it("keeps the other controls available through a pending, refused and retried script switch", async () => {
		const { p, at } = await open({ maxOutputTokens: 12500 });
		const first = p.calls.hold(CodemodeKind.contract, "switchCodemode");
		p.render(<ThingPart part="Settings" readOnly={false} {...at} />);
		const scripts = await p.screen.findByRole("switch", { name: /Use tools in scripts/ });
		await p.user.click(scripts);
		await first.made;
		await waitFor(() => assert.ok(scripts.hasAttribute("data-disabled")));
		assert.ok(scripts.hasAttribute("data-checked"));
		assert.notEqual(p.screen.getByRole("combobox").getAttribute("aria-readonly"), "true");
		const manage = p.screen.getByRole("switch", { name: /Agents in here/ });
		assert.equal(manage.hasAttribute("data-disabled"), false);
		await p.user.click(manage);
		await waitFor(() => assert.ok(manage.hasAttribute("data-unchecked")));
		first.refuse(new Error("Refused"));
		await waitFor(() => assert.ok(scripts.closest("li")?.nextElementSibling?.querySelector("[data-error-line]")));
		assert.ok(scripts.hasAttribute("data-checked"));
		await p.user.click(scripts);
		await waitFor(() => assert.ok(scripts.hasAttribute("data-unchecked")));
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.equal(p.screen.getByRole("combobox").textContent, "12,500 tokens");
	});

	it("starts Override here with inherited choices and submits checks and the budget only on Make", async () => {
		const { p, at, below } = await open({ disabled: ["manage"], maxOutputTokens: 12500 });
		p.render(
			<AddThing
				workspace={below}
				start={{ kind: CodemodeKind.name, overrides: at.thing }}
				onAdded={() => {}}
				onClose={() => {}}
			/>,
		);
		const scripts = await p.screen.findByRole("checkbox", { name: "Use tools in scripts" });
		assert.ok(scripts.hasAttribute("data-checked"));
		assert.ok(
			p.screen.getByRole("checkbox", { name: "Agents in here can change this" }).hasAttribute("data-unchecked"),
		);
		await p.user.click(scripts);
		const budget = p.screen.getByRole("combobox");
		assert.equal(budget.textContent, "12,500 tokens");
		await p.user.click(budget);
		await p.user.click(await p.screen.findByRole("option", { name: "5,000 tokens" }));
		assert.deepEqual(
			p.calls.log.filter(({ method }) =>
				["configure", "switchTool", "switchCodemode", "makeThing"].includes(method),
			),
			[],
		);
		await p.user.click(p.screen.getByRole("button", { name: "Make" }));
		await waitFor(() =>
			assert.deepEqual(
				p.calls.log
					.filter(({ method }) => method === "makeThing")
					.map(({ args }) => (args[0] as { input: unknown }).input),
				[{ enabled: false, disabled: ["manage"], maxOutputTokens: 5000 }],
			),
		);
	});

	it("starts a Make request with the suggested fields and keeps the other defaults", async () => {
		const { p, below } = await open();
		p.render(
			<CodemodeMake
				workspace={below}
				blocked={false}
				prefill={{ enabled: false, maxOutputTokens: 12500 }}
				onState={() => {}}
			/>,
		);
		assert.ok(
			(await p.screen.findByRole("checkbox", { name: "Use tools in scripts" })).hasAttribute("data-unchecked"),
		);
		assert.ok(
			p.screen.getByRole("checkbox", { name: "Agents in here can change this" }).hasAttribute("data-checked"),
		);
		assert.equal(p.screen.getByRole("combobox").textContent, "12,500 tokens");
	});

	it("offers a custom budget in order and writes just the picked budget", async () => {
		const { p, at } = await open({ disabled: ["manage"], maxOutputTokens: 12500 });
		p.render(<ThingPart part="Settings" readOnly={false} {...at} />);
		const trigger = '[data-codemode-budget] [role="combobox"]';
		await waitFor(() => assert.equal(document.querySelector(trigger)?.textContent, "12,500 tokens"));
		await p.user.click(await present(trigger));
		const options = "[data-open] [data-pick-option]";
		await waitFor(() => assert.ok(document.querySelector(options)));
		assert.deepEqual(
			Array.from(document.querySelectorAll<HTMLElement>(options), (item) => Number(item.dataset.pickOption)),
			[2000, 5000, 10000, 12500, 20000, 50000],
			"the custom budget stays in numerical order",
		);
		assert.equal(document.querySelector(`${options}[aria-selected=true]`)?.getAttribute("data-pick-option"), "12500");
		await p.user.click(await present('[data-open] [data-pick-option="20000"]'));
		await waitFor(() => assert.equal(document.querySelector(trigger)?.textContent, "20,000 tokens"));
		assert.deepEqual(
			p.calls.log.filter((call) => call.method === "configure").map(({ args }) => args[0]),
			[{ maxOutputTokens: 20000 }],
		);
		assert.equal(document.querySelector('[data-switch="manage"]')?.hasAttribute("data-checked"), false);
	});
});
