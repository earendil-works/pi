// The docs tools' page (the harness's `switchesPage`) in a page, over docs tools in Team, Anna an Editor there: the
// Settings part words them as the coding tools' are (the kind's note, one row per tool in a person's words, then Agents
// pick their own tools with its line), each on unless switched off; a flip switches its switch alone, `manage`'s too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { worldPage } from "../../../test/world-page.tsx";
import { DocsToolsKind } from "../contract.ts";

/** A docs tools switch: a tool's or `manage`. */
type Switch = "list" | "read" | "manage";

/** A page with docs tools in Team switching off `off`, Anna an Editor there and in Below under it. */
function open(off: Switch[]) {
	return worldPage(
		{
			as: "editor",
			// The harness's page facet contributes to the transcript's registries too (its tool cards), and the transcript's to the preferences'.
			builtIns: ["things", "preferences", "transcript", "harness", "docs"],
		},
		async ({ team, thing, place }) => ({
			docs: await thing(DocsToolsKind, "Docs", team, { disabled: off }),
			below: await place("Below"),
		}),
	);
}

/** The rows as shown: each switch's name, its words, whether it is on. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-switch]")].map((each) => [
		each.dataset.switch,
		each.closest("label")?.textContent,
		each.hasAttribute("data-checked"),
	]);

describe("the docs tools' page", () => {
	it("words each tool as a person would, Manage last with its line, and flips one switch", async () => {
		const { page: p, docs } = await open(["read"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={docs} workspace={p.team} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 3, "the rows drawn"));
		assert.match(document.body.textContent ?? "", /documentation for Pi Roam and its plugins/);
		assert.deepEqual(rows(), [
			["list", "List docs and summaries", true],
			["read", "Read docs and sections", false],
			[
				"manage",
				"Agents pick their own toolsWhere a person made them Admin, agents can switch these tools on or off, including ones turned off here.",
				true,
			],
		]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.deepEqual(rows().at(-1)?.[2], false, "Manage switched off"));
		assert.deepEqual(
			p.calls.log.filter((call) => call.method === "switchTool").map((call) => call.args[0]),
			[{ tool: "manage", on: false }],
		);
	});

	it("keeps saved values while a switch is pending or refused and lets other rows save independently", async () => {
		const { page: p, docs } = await open([]);
		const first = p.calls.hold(DocsToolsKind, "switchTool");
		p.render(<ThingPart part="Settings" readOnly={false} thing={docs} workspace={p.team} />);
		const list = await p.screen.findByRole("switch", { name: "List docs and summaries" });
		await p.user.click(list);
		await waitFor(() => assert.ok(list.hasAttribute("data-disabled"), "only the pending switch waits"));
		assert.ok(list.hasAttribute("data-checked"));
		const read = p.screen.getByRole("switch", { name: "Read docs and sections" });
		try {
			assert.equal(read.hasAttribute("data-disabled"), false, "other switches stay available");
			await p.user.click(read);
			await waitFor(() => assert.ok(read.hasAttribute("data-unchecked")));
		} finally {
			first.refuse(new Error("Refused"));
		}
		await waitFor(() => assert.ok(list.closest("li")?.nextElementSibling?.querySelector("[data-error-line]")));
		assert.ok(list.hasAttribute("data-checked"));
		await p.user.click(list);
		await waitFor(() => assert.ok(list.hasAttribute("data-unchecked")));
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.ok(read.hasAttribute("data-unchecked"));
	});

	it("submits the tool checkboxes together when making an override", async () => {
		const { page: p, docs, below } = await open(["read"]);
		p.render(
			<AddThing
				onAdded={() => {}}
				onClose={() => {}}
				start={{ kind: DocsToolsKind.name, overrides: docs }}
				workspace={below}
			/>,
		);
		await p.user.click(await p.screen.findByRole("checkbox", { name: "List docs and summaries" }));
		assert.deepEqual(
			p.calls.log.filter(({ method }) => method === "switchTool" || method === "makeThing"),
			[],
		);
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
		await waitFor(() =>
			assert.deepEqual(
				p.calls.log
					.filter(({ method }) => method === "makeThing")
					.map(({ args }) => (args[0] as { readonly input: unknown }).input),
				[{ disabled: ["read", "list"] }],
			),
		);
	});
});
