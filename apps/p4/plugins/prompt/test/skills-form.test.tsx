// The skills' Settings part at a place (`skills-form.tsx`) on page stand-ins, ten project skills listed at This
// device's home: one skill's description changing draws that skill's row alone, though every listing arrives as new
// objects (a row takes its skill's fields); a switch turned with nothing it offers changing draws no row. The part in
// a browser on the real server: `skills-form.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { SkillsKind } from "../contract.ts";
import { SkillsSettings } from "../skills-form.tsx";
import { type SkillsFound, SkillsList } from "../skills-list.ts";

const pi = ids.workspace("pi");
const skills = ids.thing("skills", SkillsKind);
const device = ids.thing("device", ThisDevice);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it. */
function Part() {
	const hold = useThing(SkillsKind, pi, skills, []);
	return hold.kind === "ready" ? (
		<SkillsSettings held={hold.held} readOnly={false} route={NO_ROUTE} thing={skills} workspace={pi} />
	) : null;
}

/** Ten project skills, the first one's description `first`, every object new. */
function found(first: string): SkillsFound {
	return {
		kind: "found",
		skills: Array.from({ length: 10 }, (_, n) => ({
			name: `skill-${n}`,
			description: n === 0 ? first : `Skill ${n}`,
			path: `/home/anna/.agents/skills/skill-${n}/SKILL.md`,
			source: "project" as const,
			disableModelInvocation: false,
		})),
		skipped: [],
	};
}

describe("the skills a place's Settings list, on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws only the skill that changed, and no row for a switch that changes nothing shown", async () => {
		const listed = standInValue<SkillsFound>(found("Reviews a change"));
		const user = standInValue<boolean>(true);
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [
						{ thing: skills, kind: SkillsKind.name, name: "Skills", ticks: ["read", "edit"] },
						{ thing: device, kind: ThisDevice.name, name: "This device", ticks: ["work"] },
					],
				},
				serve: [
					standIn(SkillsKind, ({ self, answer }) => ({
						user: () => user.watch(self),
						project: () => constant(true),
						set: (args, ctx) => answer("set", args, ctx),
					})),
					{
						serve: (host) =>
							host.serve(
								SkillsList,
								(_params, _principal, _admitted, self) => ({ skills: listed.watch(self) }),
								{ admit: () => constant(allow({ kind: ThisDevice.name })) },
							),
					},
				],
			},
			context,
		);
		page.render(<Part />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-skills-skill]").length, 10));
		page.rendered("SkillRow");
		listed.set(found("Reviews a change, line by line"));
		await page.screen.findByText(/line by line/);
		assert.deepEqual(page.rendered("SkillRow"), ["/home/anna/.agents/skills/skill-0/SKILL.md"]);
		page.rendered("Skills");
		user.set(false);
		await waitFor(() => assert.notEqual(page!.rendered("Skills").length, 0));
		assert.deepEqual(page.rendered("SkillRow"), [], "the user's switch offers none of them");
		assert.deepEqual(page.errors, []);
	});
});
