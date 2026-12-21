// The shared make form of the switch kinds (`switches-form.tsx`, `SwitchesMake`, through `useOverriddenStart`) on page
// stand-ins, overriding a thing from above: it starts from the switches its hold reads, in that hold's first answer,
// and from both on where the reader can't read the thing. The parts in a browser on the real server:
// `skills-form.test.ts`, `templates-form.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AgentsFilesMake } from "../agents-files-form.tsx";
import { SkillsKind, type SkillsSwitches } from "../contract.ts";
import { SkillsMake } from "../skills-form.tsx";
import { TemplatesMake } from "../templates-form.tsx";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const skills = ids.thing("skills", SkillsKind);

/** Pi holding the skills (`ticks`: the reader's on them, `[]`: not let in) > Team, where the form makes one. */
async function opened(ticks: readonly string[]): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: skills, kind: SkillsKind.name, name: "Skills", ticks }],
				children: [{ workspace: team, kind: ids.kind("roam-test.place"), name: "Team" }],
			},
			serve: [
				standIn(SkillsKind, ({ answer }) => ({
					user: () => constant(false),
					project: () => constant(true),
					set: (args, ctx) => answer("set", args, ctx),
				})),
			],
		},
		context,
	);
}

describe("the switch kinds' make form overriding a thing", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The form overriding the skills from Team; every state it told, in order. */
	function rendered(on: PageStandIns, prefill?: Partial<SkillsSwitches>): MakeState<SkillsSwitches>[] {
		const states: MakeState<SkillsSwitches>[] = [];
		on.render(
			<SkillsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				overrides={skills}
				prefill={prefill}
				workspace={team}
			/>,
		);
		return states;
	}

	it("starts its checkboxes from the source and changes the draft when a box is clicked", async () => {
		page = await opened(["read"]);
		const states = rendered(page);
		await waitFor(() => assert.ok(document.querySelector("[data-skills-make]") !== null, "the form shows"));
		assert.deepEqual(states.at(-1), { kind: "ready", input: { user: false, project: true } });
		const choices = page.screen.getAllByRole("checkbox");
		assert.equal(choices.length, 2);
		await page.user.click(choices.find((choice) => choice.getAttribute("data-skills-switch") === "project")!);
		assert.deepEqual(states.at(-1), { kind: "ready", input: { user: false, project: false } });
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "set"),
			[],
		);
		assert.deepEqual(page.errors, []);
	});

	it("keeps every source checkbox on the submitted draft while Make is blocked", async () => {
		page = await opened(["read"]);
		page.render(
			<>
				<AgentsFilesMake blocked workspace={team} prefill={{ workingFolder: false }} onState={() => {}} />
				<SkillsMake blocked workspace={team} overrides={skills} onState={() => {}} />
				<TemplatesMake blocked workspace={team} prefill={{ project: false }} onState={() => {}} />
			</>,
		);
		await waitFor(() => assert.equal(page!.screen.getAllByRole("checkbox").length, 7));
		const choices = page.screen.getAllByRole("checkbox");
		assert.ok(choices.every((choice) => choice.hasAttribute("data-disabled")));
		assert.deepEqual(
			choices.map((choice) => choice.hasAttribute("data-checked")),
			[true, true, false, true, false, false, true],
		);
		assert.deepEqual(page.errors, []);
	});

	it("uses an explicit false suggestion and inherits the other switch", async () => {
		page = await opened(["read"]);
		const states = rendered(page, { project: false });
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { user: false, project: false } }));
	});

	it("starts with both on where the reader can't read the thing", async () => {
		page = await opened([]);
		const states = rendered(page);
		await waitFor(() => assert.ok(document.querySelector("[data-skills-make]") !== null, "the form shows"));
		assert.deepEqual(states.at(-1), { kind: "ready", input: { user: true, project: true } });
		assert.deepEqual(page.errors, []);
	});
});
