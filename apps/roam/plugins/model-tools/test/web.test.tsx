// The model tools' page side (`switches.tsx`) in a page, over model tools in Team, Anna an Editor there: the Settings part
// shows one row per tool, then Agents pick their own tools (`manage`) with its line, each on unless switched off; a flip
// switches its switch alone, `manage`'s too. The make form hands a flip of `manage` on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { worldPage } from "../../../test/world-page.tsx";
import { type ModelSwitch, ModelToolsKind } from "../contract.ts";

/** A page with model tools in Team switching off `off`, Anna an Editor there and in Below under it. */
function open(off: ModelSwitch[]) {
	return worldPage(
		{
			as: "editor",
			// The model tools plugin's page facet contributes to the transcript's registries too (its tool cards), and
			// the transcript's to the preferences'.
			builtIns: ["things", "preferences", "transcript", "model-tools"],
		},
		async ({ team, thing, place }) => ({
			tools: await thing(ModelToolsKind, "Model tools", team, { disabled: off }),
			below: await place("Below"),
		}),
	);
}

/** The rows as shown, in order: each switch's name, its words, whether it is on. */
const rows = () =>
	[
		...document.querySelectorAll<HTMLElement>("[data-model-tools-switches] [data-model-tools-switch], [data-switch]"),
	].map((each) => [
		each.dataset.modelToolsSwitch ?? each.dataset.switch,
		each.closest("label")?.textContent,
		each.hasAttribute("data-checked"),
	]);

/** The `manage` row's words (the harness's). */
const MANAGE_WORDS =
	"Agents pick their own toolsWhere a person made them Admin, agents can switch these tools on or off, including ones turned off here.";

/** The calls of `method` made, each its arguments. */
const calls = (p: ComponentPage, method: string) =>
	p.calls.log.filter((call) => call.method === method).map(({ args }) => args[0]);

describe("the model tools' page side", () => {
	it("shows Agents pick their own tools last, and an Editor switches manage off by it alone", async () => {
		const { page: p, tools } = await open(["images"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={p.team} />);
		await waitFor(() => assert.equal(rows().length, 3, "the rows drawn"));
		assert.deepEqual(rows(), [
			["classifiers", "Classify text and imagesReturns a label, a score or a yes-or-no answer.", true],
			["images", "Generate imagesSaves generated images on the session's machine.", false],
			["manage", MANAGE_WORDS, true],
		]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.equal(rows().at(-1)?.[2], false, "manage switched off"));
		assert.deepEqual(calls(p, "switchTool"), [{ tool: "manage", on: false }]);
	});

	it("keeps image and management switches available while a classifier change is pending", async () => {
		const { page: p, tools } = await open([]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={p.team} />);
		const classify = await p.screen.findByRole("switch", { name: /Classify text/ });
		p.frames.gate("");
		try {
			await p.user.click(classify);
			await waitFor(() => assert.ok(classify.hasAttribute("data-disabled")));
			assert.ok(classify.hasAttribute("data-checked"));
			assert.ok(classify.matches(":disabled, [aria-disabled=true]"));
			assert.equal(classify.getAttribute("aria-checked"), "true");
			assert.equal(document.querySelectorAll("[role=switch][data-disabled]").length, 1);
			await p.user.click(p.screen.getByRole("switch", { name: /Generate images/ }));
		} finally {
			p.frames.release();
		}
		await waitFor(() =>
			assert.deepEqual(
				rows().map((row) => row[2]),
				[false, false, true],
			),
		);
	});

	it("shows a refused management change under its switch and clears it on retry", async () => {
		const { page: p, tools } = await open([]);
		const first = p.calls.hold(ModelToolsKind, "switchTool");
		p.render(<ThingPart part="Settings" readOnly={false} thing={tools} workspace={p.team} />);
		const manage = await p.screen.findByRole("switch", { name: /Agents pick/ });
		await p.user.click(manage);
		try {
			await waitFor(() => assert.ok(manage.matches(":disabled, [aria-disabled=true]")));
			assert.equal(document.querySelectorAll("[role=switch][data-disabled]").length, 1);
			assert.equal(manage.getAttribute("aria-checked"), "true");
		} finally {
			first.refuse(new Error("Refused"));
		}
		await waitFor(() => assert.ok(manage.closest("li")?.nextElementSibling?.querySelector("[data-error-line]")));
		assert.ok(manage.hasAttribute("data-checked"));
		assert.equal(manage.matches(":disabled, [aria-disabled=true]"), false);
		assert.ok(p.screen.getByRole("alert").closest("li") === manage.closest("li")?.nextElementSibling);
		await p.user.click(manage);
		await waitFor(() => assert.ok(manage.hasAttribute("data-unchecked")));
		assert.ok(document.querySelector("[data-error-line]") === null);
	});

	it("the make form starts manage from the model tools it overrides, and hands its flip on", async () => {
		const { page: p, tools, below } = await open(["manage"]);
		p.render(
			<AddThing
				onAdded={() => {}}
				onClose={() => {}}
				start={{ kind: ModelToolsKind.name, overrides: tools }}
				workspace={below}
			/>,
		);
		await waitFor(() => assert.equal(rows().at(-1)?.[0], "manage", "the rows drawn"));
		assert.equal(rows().at(-1)?.[2], false, "manage off as in the one it overrides");
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.equal(rows().at(-1)?.[2], true, "manage switched on"));
		await waitFor(() => assert.ok(document.querySelector("[data-things-make-go]") !== null, "Make"));
		p.frames.gate("");
		try {
			await p.user.click(await p.screen.findByRole("button", { name: "Make" }));
			await waitFor(() => assert.ok(p.frames.held().length > 0));
			const choices = p.screen.getAllByRole("checkbox");
			assert.ok(
				choices.every((box) => box.hasAttribute("data-disabled")),
				"the submitted choices stay fixed",
			);
		} finally {
			p.frames.release();
		}
		await waitFor(() => assert.equal(calls(p, "makeThing").length, 1, "made"));
		assert.deepEqual((calls(p, "makeThing")[0] as { readonly input: unknown }).input, { disabled: [] });
	});
});
