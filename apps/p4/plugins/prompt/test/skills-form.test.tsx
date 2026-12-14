// The skills' Settings part at a place (`skills-form.tsx`) on page stand-ins, ten project skills listed at This
// device's home: one skill's description changing draws that skill's row alone, though every listing arrives as new
// objects (a row takes its skill's fields); a switch turned with nothing it offers changing draws no row. At each place
// of the place world (`place-stand-ins.tsx`, ERNDL-1768): from a session the skills its agent gets under the switches,
// each its name, description and file, project ones first, then the files left out, listed where the session works;
// at Global This device's home's, a switch turned off taking its skills out; at a project where its defaults start new
// sessions. The part in a browser on the real server: `skills-form.test.ts` (the session's list on a phone).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { SkillsKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { SkillsSettings } from "../skills-form.tsx";
import { type SkillsFound, SkillsList } from "../skills-list.ts";
import { MACHINE, PI, PROJECT, placeStandIns, readOnlyAt, SESSION, thingAtPi, WORK } from "./place-stand-ins.tsx";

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

/** The skills a location gives in the place world: its working folder's project skill and file left out, the user's. */
const REVIEW = `${WORK}/.pi/skills/review/SKILL.md`;
const BARE = `${WORK}/.pi/skills/bare/SKILL.md`;
const COMMIT = "/home/anna/.pi/agent/skills/commit/SKILL.md";

/** What the server finds at each location: the working folder's skills and the user's; at the home, the user's. */
function foundAt(folder: string): SkillsFound {
	const commit = {
		name: "commit",
		description: "Writes commits.",
		path: COMMIT,
		source: "user" as const,
		disableModelInvocation: false,
	};
	if (folder === HOME_FOLDER) return { kind: "found", skills: [commit], skipped: [] };
	if (folder !== WORK) throw new Error(`skills-form: no skills asked at "${folder}"`);
	return {
		kind: "found",
		skills: [
			{
				name: "review",
				description: "Reviews code.",
				path: REVIEW,
				source: "project",
				disableModelInvocation: false,
			},
			commit,
		],
		skipped: [{ path: BARE, source: "project" }],
	};
}

// The browser's `skills-form.test.ts` keeps the session's list on a phone, as the real server finds the files.
describe("the skills a place's Settings list, at each place, on stand-ins", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The world with Pi's skills (Anna may edit them), the part drawn at `place`. */
	const open = async (place: WorkspaceId, viewport: Viewport = DESKTOP) => {
		const switches = { user: standInValue(true), project: standInValue(true) };
		page = await placeStandIns(
			{
				thing: thingAtPi(skills, SkillsKind.name, ["read", "edit"]),
				viewport,
				serve: [
					standIn(SkillsKind, ({ self, answer }) => ({
						user: () => switches.user.watch(self),
						project: () => switches.project.watch(self),
						set: async (args, ctx) => {
							if (args.user !== undefined) switches.user.set(args.user);
							if (args.project !== undefined) switches.project.set(args.project);
							return answer("set", args, ctx);
						},
					})),
					{
						serve: (host) =>
							host.serve(SkillsList, ({ folder }) => ({ skills: constant(foundAt(folder)) }), {
								admit: () => constant(allow({ kind: ThisDevice.name })),
							}),
					},
				],
			},
			context,
		);
		page.render(<PartAt place={place} />);
		return page;
	};

	/** The lines of the row `selector` names, once it shows. */
	const rowLines = async (selector: string) => {
		await waitFor(() => assert.ok(document.querySelector(selector) !== null, selector));
		return (document.querySelector(selector)?.textContent ?? "").split("\n");
	};

	/** The heading over the skills, once it shows. */
	const heading = async () => {
		await waitFor(() => assert.ok(document.querySelector("[data-skills-heading]") !== null, "the heading"));
		return document.querySelector("[data-skills-heading]")?.textContent;
	};

	/** The locations the part listed, as its holds of `SkillsList` name them. */
	const listedAt = (p: PageStandIns) =>
		p.frames
			.holds()
			.filter((hold) => hold.contract === SkillsList.name)
			.map((hold) => JSON.parse(hold.params));

	it("lists the session's skills under the switches: name, description, file; then those left out (desktop)", async () => {
		const p = await open(SESSION);
		assert.deepEqual(await rowLines('[data-skills-skill="review"]'), ["review", "Reviews code.", REVIEW]);
		assert.deepEqual(await rowLines('[data-skills-skill="commit"]'), ["commit", "Writes commits.", COMMIT]);
		assert.equal(await heading(), "This session's agent gets:");
		assert.deepEqual(await rowLines(`[data-skills-skipped="${BARE}"]`), [BARE, "No description."]);
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-skills-skill]")].map((row) => row.dataset.skillsSkill),
			["review", "commit"],
			"project skills first",
		);
		assert.deepEqual(
			listedAt(p),
			[{ workspace: SESSION, machine: MACHINE, folder: WORK }],
			"where the session works",
		);
		assert.deepEqual(p.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`at Global, lists the home's skills and takes the user's out once their switch is turned off (${form})`, async () => {
			const p = await open(PI, viewport);
			await rowLines('[data-skills-skill="commit"]');
			assert.equal(await heading(), "New sessions here get:");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: PI, machine: MACHINE, folder: HOME_FOLDER }],
				"This device's home",
			);
			await p.user.click(document.querySelector<HTMLElement>('[data-skills-switch="user"]')!);
			assert.deepEqual(await rowLines('[data-skills-state="none"]'), ["No skills apply here."]);
			assert.deepEqual(
				p.log.calls.filter((call) => call.method === "set").map((call) => call.args),
				[{ user: false }],
				"the user's switch turned off",
			);
			assert.deepEqual(p.errors, []);
		});

		it(`lists what new sessions get at a project, where its defaults start them (${form})`, async () => {
			const p = await open(PROJECT, viewport);
			await rowLines('[data-skills-skill="review"]');
			assert.equal(await heading(), "New sessions here get:");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: PROJECT, machine: MACHINE, folder: WORK }],
				"where its defaults start",
			);
			assert.deepEqual(p.errors, []);
		});
	}
});

/** Pi's skills' part as a place's Settings face draws it at `place` (read only below Pi). */
function PartAt({ place }: { readonly place: WorkspaceId }) {
	const hold = useThing(SkillsKind, place, skills, []);
	return hold.kind === "ready" ? (
		<SkillsSettings held={hold.held} readOnly={readOnlyAt(place)} route={NO_ROUTE} thing={skills} workspace={place} />
	) : null;
}
