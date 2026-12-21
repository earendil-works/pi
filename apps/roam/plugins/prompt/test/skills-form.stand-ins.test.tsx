// The skills' Settings part at a place (`skills-form.tsx`) on page stand-ins, ten project skills listed at This
// device's home: one skill's description changing draws that skill's row alone, though every listing arrives as new
// objects (a row takes its skill's fields); a switch turned with nothing it offers changing draws no row. At each place
// of the place world (`place-stand-ins.tsx`, ERNDL-1768): from a session the skills its agent gets under the switches,
// each its name, description and file, project ones first, then the files left out, listed where the session works;
// at Global This device's home's, a switch turned off taking its skills out; at a project where its defaults start new
// sessions. The part in a browser on the real server: `skills-form.test.ts` (the session's list on a phone).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInList,
	type StandInValue,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useSwitchesInEffect } from "../composer-place.tsx";
import { SkillsKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { SkillsSettings } from "../skills-form.tsx";
import { SkillOrder, type SkillRow, SkillsList, SkippedOrder, type SkippedRow } from "../skills-list.ts";
import { SWITCHES } from "../switches-form.tsx";
import { MACHINE, PI, PROJECT, placeStandIns, readOnlyAt, SESSION, thingAtPi, WORK } from "./place-stand-ins.tsx";

const pi = ids.workspace("pi");
const skills = ids.thing("skills", SkillsKind);
const device = ids.thing("device", ThisDevice);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it. */
function Part() {
	const hold = useThing(SkillsKind, pi, skills, SWITCHES);
	return hold.kind === "ready" ? (
		<SkillsSettings held={hold.held} readOnly={false} kept={null} route={NO_ROUTE} thing={skills} workspace={pi} />
	) : null;
}

/** Ten project skills, the first one's description `first`, every object new; the last mention-only when asked. */
function found(first: string, mentionOnly = false): SkillRow[] {
	return Array.from({ length: 10 }, (_, n) => ({
		position: n,
		name: `skill-${n}`,
		description: n === 0 ? first : `Skill ${n}`,
		path: `/home/anna/.agents/skills/skill-${n}/SKILL.md`,
		source: "project" as const,
		disableModelInvocation: mentionOnly && n === 9,
	}));
}

/** The part's page: the skills thing's user switch `user` (failing with `failing`), the list's rows `listed`. */
async function opened(
	listed: StandInList<typeof SkillRow>,
	user: StandInValue<boolean>,
	failing = false,
): Promise<PageStandIns> {
	const skipped = standInRows("skipped", SkippedOrder, []);
	return pageStandIns(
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
				listed,
				skipped,
				standIn(SkillsKind, ({ self, answer }) => ({
					user: () => {
						if (failing) throw new Error("the switch can't be read");
						return user.watch(self);
					},
					project: () => constant(true),
					set: (args, ctx) => answer("set", args, ctx),
				})),
				{
					serve: (host) =>
						host.serve(
							SkillsList,
							(_params, _principal, _admitted, self) => ({
								status: constant("found" as const),
								skills: listed.list(self, "skills").value,
								skipped: skipped.list(self, "skipped").value,
							}),
							{ admit: () => constant(allow({ kind: ThisDevice.name, within: "machine" })) },
						),
				},
			],
		},
		context,
	);
}

describe("the skills a place's Settings list, on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws only the skill that changed, and no row for a switch that changes nothing shown", async () => {
		const listed = standInRows("skills", SkillOrder, found("Reviews a change"));
		const user = standInValue<boolean>(true);
		page = await opened(listed, user);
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

	it("keeps skipped files and their sources when no skill can be mentioned", async () => {
		const entry = { ...found("Reviews")[0]!, name: "x".repeat(201) };
		const duplicate = {
			...entry,
			position: 1,
			path: "/home/anna/.config/pi/skills/review/SKILL.md",
			source: "user" as const,
		};
		page = await opened(standInRows("skills", SkillOrder, [entry, duplicate]), standInValue(true));
		page.render(<Part />);
		await page.screen.findByText("No skills apply here.");
		assert.equal(page.screen.getByRole("heading").textContent, "Skipped skills");
		assert.deepEqual(
			[...document.querySelectorAll("[data-skills-skipped]")].map((row) => row.textContent),
			[
				`Project skills · ${entry.path}\nIts name is too long to mention with @.`,
				`Home folder skills · ${duplicate.path}\nIts name is taken by ${entry.path}.`,
			],
		);
		assert.deepEqual(page.errors, []);
	});

	it("says which skill the agent gets only when mentioned", async () => {
		page = await opened(standInRows("skills", SkillOrder, found("Reviews", true)), standInValue<boolean>(true));
		page.render(<Part />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-skills-mention-only]").length, 1));
		assert.match(
			document.querySelector('[data-skills-skill="skill-9"]')?.textContent ?? "",
			/Only when mentioned with @/,
		);
		assert.deepEqual(page.errors, []);
	});
});

/** The skills a location gives in the place world: its working folder's project skill and file left out, the user's. */
const REVIEW = `${WORK}/.pi/skills/review/SKILL.md`;
const BARE = `${WORK}/.pi/skills/bare/SKILL.md`;
const COMMIT = "/home/anna/.config/pi/skills/commit/SKILL.md";

/** What the server finds at each location: the working folder's skills and the user's; at the home, the user's. */
function foundAt(folder: string): { readonly skills: SkillRow[]; readonly skipped: SkippedRow[] } {
	const commit = (position: number): SkillRow => ({
		position,
		name: "commit",
		description: "Writes commits.",
		path: COMMIT,
		source: "user",
		disableModelInvocation: false,
	});
	if (folder === HOME_FOLDER) return { skills: [commit(0)], skipped: [] };
	if (folder !== WORK) throw new Error(`skills-form: no skills asked at "${folder}"`);
	return {
		skills: [
			{
				position: 0,
				name: "review",
				description: "Reviews code.",
				path: REVIEW,
				source: "project",
				disableModelInvocation: false,
			},
			commit(1),
		],
		skipped: [{ position: 0, path: BARE, source: "project" }],
	};
}

/** The lists the server serves at the home and at the working folder, by folder. */
function listsAt() {
	const at = (folder: string) => ({
		skills: standInRows(`skills-${folder === HOME_FOLDER ? "home" : "work"}`, SkillOrder, foundAt(folder).skills),
		skipped: standInRows(
			`skipped-${folder === HOME_FOLDER ? "home" : "work"}`,
			SkippedOrder,
			foundAt(folder).skipped,
		),
	});
	const home = at(HOME_FOLDER);
	const work = at(WORK);
	return {
		served: [home.skills, home.skipped, work.skills, work.skipped],
		of: (folder: string) => (folder === HOME_FOLDER ? home : work),
	};
}

// The browser's `skills-form.test.ts` keeps the session's list on a phone, as the real server finds the files.
describe("the skills a place's Settings list, at each place, on stand-ins", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The world with Pi's skills (Anna may edit them), the part drawn at `place`. */
	const open = async (place: WorkspaceId, viewport: Viewport = DESKTOP) => {
		const switches = { user: standInValue<boolean>(true), project: standInValue<boolean>(true) };
		const lists = listsAt();
		page = await placeStandIns(
			{
				thing: thingAtPi(skills, SkillsKind.name, ["read", "edit"]),
				viewport,
				serve: [
					standIn(SkillsKind, ({ self }) => ({
						user: () => switches.user.watch(self),
						project: () => switches.project.watch(self),
						set: async (args) => {
							if (args.user !== undefined) switches.user.set(args.user);
							if (args.project !== undefined) switches.project.set(args.project);
							return null;
						},
					})),
					...lists.served,
					{
						serve: (host) =>
							host.serve(
								SkillsList,
								({ folder }, _principal, _admitted, self) => {
									const { skills: rows, skipped } = lists.of(folder);
									return {
										status: constant("found" as const),
										skills: rows.list(self, "skills").value,
										skipped: skipped.list(self, "skipped").value,
									};
								},
								{ admit: () => constant(allow({ kind: ThisDevice.name, within: "machine" })) },
							),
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
		assert.deepEqual(await rowLines('[data-skills-skill="review"]'), [
			"@review · Project skills",
			"Reviews code.",
			REVIEW,
		]);
		assert.deepEqual(await rowLines('[data-skills-skill="commit"]'), [
			"@commit · Home folder skills",
			"Writes commits.",
			COMMIT,
		]);
		assert.equal(await heading(), "Skills for this session");
		assert.deepEqual(
			p.screen.getAllByRole("heading").map((item) => item.textContent),
			["Skills for this session", "Skipped skills"],
		);
		assert.ok(p.screen.getAllByRole("switch").every((row) => row.hasAttribute("data-disabled")));
		assert.deepEqual(await rowLines(`[data-skills-skipped="${BARE}"]`), [
			`Project skills · ${BARE}`,
			"No description.",
		]);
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
			assert.equal(await heading(), "Skills for new sessions");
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
			await waitFor(() => assert.ok(!document.querySelector("[data-skills-switch][data-disabled]")));
			assert.ok(!document.querySelector("[data-error-line]"));
			assert.deepEqual(p.errors, []);
		});

		it(`lists what new sessions get at a project, where its defaults start them (${form})`, async () => {
			const p = await open(PROJECT, viewport);
			await rowLines('[data-skills-skill="review"]');
			assert.equal(await heading(), "Skills for new sessions");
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
	const hold = useThing(SkillsKind, place, skills, SWITCHES);
	return hold.kind === "ready" ? (
		<SkillsSettings
			held={hold.held}
			readOnly={readOnlyAt(place)}
			kept={null}
			route={NO_ROUTE}
			thing={skills}
			workspace={place}
		/>
	) : null;
}

describe("the switches in effect, for the @ and / sources", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** What `useSwitchesInEffect` answers, as text. */
	function Probe() {
		const state = useSwitchesInEffect(pi, SkillsKind);
		return <p data-probe={state.kind}>{state.kind === "failed" ? state.error : ""}</p>;
	}

	it("say a switch that can't be read, so a source ends with why instead of searching for good", async () => {
		page = await opened(standInRows("skills", SkillOrder, []), standInValue<boolean>(true), true);
		page.render(<Probe />);
		await waitFor(() => assert.equal(document.querySelector<HTMLElement>("[data-probe]")?.dataset.probe, "failed"));
		assert.ok((document.querySelector("[data-probe]")?.textContent ?? "") !== "", "with its words");
	});
});
