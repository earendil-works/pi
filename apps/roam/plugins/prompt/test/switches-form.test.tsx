// The shared make form of the switch kinds (`switches-form.tsx`, `SwitchesMake`, through `useOverriddenStart`) in a page of
// its own, overriding the Pi's skills from Team on the real server: it starts from the switches its hold reads, in that hold's first answer,
// and from both on where the reader can't read the thing. The parts in a browser on the real server:
// `skills-form.test.ts`, `templates-form.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { present, worldPage } from "../../../test/world-page.tsx";
import { AgentsFilesMake } from "../agents-files-form.tsx";
import { type SkillsId, SkillsKind, type SkillsSwitches } from "../contract.ts";
import { SkillsMake } from "../skills-form.tsx";
import { TemplatesMake } from "../templates-form.tsx";
import { seeded, setsOf, turned } from "./prompt-world.tsx";

/**
 * The page of an Editor of Team, where the form makes one, below the Pi whose skills' user switch is off; `shut`: the
 * Pi's skills shut to her there.
 */
async function opened({ shut = false } = {}): Promise<{ readonly page: ComponentPage; readonly skills: SkillsId }> {
	const { page } = await worldPage({ builtIns: ["things"] }, async ({ pi, team, role, things }) => {
		const skills = (await things.placesIn(pi)).find(({ kind }) => kind === SkillsKind.name)!.thing;
		if (shut) await role(team, "none", { thing: skills });
		return {};
	});
	await turned(page, SkillsKind, "user", false);
	return { page, skills: await seeded(page, SkillsKind) };
}

describe("the switch kinds' make form overriding a thing", () => {
	/** The form overriding the skills from Team; every state it told, in order. */
	function rendered(
		{ page, skills }: Awaited<ReturnType<typeof opened>>,
		prefill?: Partial<SkillsSwitches>,
	): MakeState<SkillsSwitches>[] {
		const states: MakeState<SkillsSwitches>[] = [];
		page.render(
			<SkillsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				overrides={skills}
				prefill={prefill}
				workspace={page.team}
			/>,
		);
		return states;
	}

	it("starts its checkboxes from the source and changes the draft when a box is clicked", async () => {
		const world = await opened();
		const { page } = world;
		const states = rendered(world);
		await present("[data-skills-make]");
		assert.deepEqual(states.at(-1), { kind: "ready", input: { user: false, project: true } });
		const choices = page.screen.getAllByRole("checkbox");
		assert.equal(choices.length, 2);
		await page.user.click(choices.find((choice) => choice.getAttribute("data-skills-switch") === "project")!);
		assert.deepEqual(states.at(-1), { kind: "ready", input: { user: false, project: false } });
		assert.deepEqual(setsOf(page), []);
	});

	it("keeps every source checkbox on the submitted draft while Make is blocked", async () => {
		const { page, skills } = await opened();
		page.render(
			<>
				<AgentsFilesMake blocked workspace={page.team} prefill={{ workingFolder: false }} onState={() => {}} />
				<SkillsMake blocked workspace={page.team} overrides={skills} onState={() => {}} />
				<TemplatesMake blocked workspace={page.team} prefill={{ project: false }} onState={() => {}} />
			</>,
		);
		await waitFor(() => assert.equal(page.screen.getAllByRole("checkbox").length, 7));
		const choices = page.screen.getAllByRole("checkbox");
		assert.ok(choices.every((choice) => choice.hasAttribute("data-disabled")));
		assert.deepEqual(
			choices.map((choice) => choice.hasAttribute("data-checked")),
			[true, true, false, true, false, false, true],
		);
	});

	it("uses an explicit false suggestion and inherits the other switch", async () => {
		const states = rendered(await opened(), { project: false });
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { user: false, project: false } }));
	});

	it("starts with both on where the reader can't read the thing", async () => {
		const world = await opened({ shut: true });
		const states = rendered(world);
		await present("[data-skills-make]");
		await world.page.loaded();
		assert.deepEqual(states.at(-1), { kind: "ready", input: { user: true, project: true } });
	});
});
