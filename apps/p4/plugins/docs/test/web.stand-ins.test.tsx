// The docs tools' page (the harness's `switchesPage`) on page stand-ins, Pi's docs tools and Anna an Editor of them:
// the Settings part words them as the coding tools' are (the kind's note, one row per tool in a person's words, then
// Agents pick their own tools with its line), each on unless switched off; a flip switches its switch alone, `manage`'s too.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { AddThing, ThingPart } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { DocsToolsKind } from "../contract.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const docs = ids.thing("docs", DocsToolsKind);

/** A docs tools switch: a tool's or `manage`. */
type Switch = "list" | "read" | "manage";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A page with Pi's docs tools switching off `off`, Anna an Editor of them; a flip lands as the value takes it. */
async function open(off: Switch[]): Promise<PageStandIns> {
	const disabled = standInValue<Switch[]>(off);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			// The harness's page facet contributes to the transcript's registries too (its tool cards), and the transcript's to the preferences'.
			builtIns: ["things", "preferences", "transcript", "harness", "docs"],
			viewport: DESKTOP,
			kinds: [DocsToolsKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: docs, kind: DocsToolsKind.name, name: "Docs", ticks: ["read", "edit"] }],
				children: [{ workspace: team, kind: ids.kind("p4-test.place"), name: "Team", makes: [DocsToolsKind.name] }],
			},
			serve: [
				standIn(DocsToolsKind, ({ self }) => ({
					disabled: () => disabled.watch(self),
					switchTool: async ({ tool, on }) => {
						disabled.set(on ? disabled.value.filter((each) => each !== tool) : [...disabled.value, tool]);
						return disabled.value;
					},
				})),
			],
			answers: (call) =>
				call.method === "makeThing" ? { kind: "thing", thing: ids.thing("made", DocsToolsKind) } : undefined,
		},
		context,
	);
	return page;
}

/** The rows as shown: each switch's name, its words, whether it is on. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-switch]")].map((each) => [
		each.dataset.switch,
		each.closest("label")?.textContent,
		each.hasAttribute("data-checked"),
	]);

describe("the docs tools' page on stand-ins", () => {
	it("words each tool as a person would, Manage last with its line, and flips one switch", async () => {
		const p = await open(["read"]);
		p.render(<ThingPart part="Settings" readOnly={false} thing={docs} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 3, "the rows drawn"));
		assert.match(document.body.textContent ?? "", /Agents read Pi Roam's documentation and every plugin's/);
		assert.deepEqual(rows(), [
			["list", "List docs", true],
			["read", "Read docs", false],
			[
				"manage",
				"Agents pick their own toolsWhere a person made them Admin, agents can switch these tools on or off, including ones turned off here.",
				true,
			],
		]);
		await p.user.click(document.querySelector<HTMLElement>('[data-switch="manage"]')!);
		await waitFor(() => assert.deepEqual(rows().at(-1)?.[2], false, "Manage switched off"));
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "switchTool").map((call) => call.args),
			[{ tool: "manage", on: false }],
		);
		assert.deepEqual(p.errors, []);
	});

	it("submits the tool checkboxes together when making an override", async () => {
		const p = await open(["read"]);
		p.render(
			<AddThing
				onAdded={() => {}}
				onClose={() => {}}
				start={{ kind: DocsToolsKind.name, overrides: docs }}
				workspace={team}
			/>,
		);
		await p.user.click(await p.screen.findByRole("checkbox", { name: "List docs" }));
		assert.deepEqual(
			p.log.calls.filter(({ method }) => method === "switchTool" || method === "makeThing"),
			[],
		);
		await p.user.click(await p.screen.findByRole("button", { name: "Make" }));
		await waitFor(() =>
			assert.deepEqual(
				p.log.calls
					.filter(({ method }) => method === "makeThing")
					.map(({ args }) => (args as { readonly input: unknown }).input),
				[{ disabled: ["read", "list"] }],
			),
		);
		assert.deepEqual(p.errors, []);
	});
});
