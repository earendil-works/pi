// The context tools' page (`switches.tsx`) on page stand-ins, Pi's context tools and Anna an Editor of them: the
// Settings part shows one switch per tool, the search hits, and last "Agents pick their own tools" (`manage`), each on
// unless switched off; a flip of `manage` switches it alone.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { ThingPart } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ContextSwitch, ContextToolsKind } from "../contract.ts";

const pi = ids.workspace("pi");
const tools = ids.thing("context", ContextToolsKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A page with Pi's context tools switching off `off`, Anna an Editor of them; a flip lands as the value takes it. */
async function open(off: ContextSwitch[]): Promise<PageStandIns> {
	const disabled = standInValue<ContextSwitch[]>(off);
	const searchLimit = standInValue<number>(10);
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
				things: [{ thing: tools, kind: ContextToolsKind.name, name: "Context tools", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(ContextToolsKind, ({ self }) => ({
					disabled: () => disabled.watch(self),
					searchLimit: () => searchLimit.watch(self),
					switchTool: async ({ tool, on }) => {
						disabled.set(on ? disabled.value.filter((each) => each !== tool) : [...disabled.value, tool]);
						return disabled.value;
					},
					configure: async (change) => {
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

describe("the context tools' page on stand-ins", () => {
	it("shows Agents pick their own tools last, and flips it alone", async () => {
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
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "switchTool").map((call) => call.args),
			[{ tool: "manage", on: false }],
		);
		assert.deepEqual(p.errors, []);
	});
});
