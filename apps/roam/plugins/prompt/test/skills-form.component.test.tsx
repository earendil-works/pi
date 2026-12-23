// The skills' Settings part at a place (`skills-form.tsx`) on the real server (`prompt-world.tsx`), ten project skills listed where a session
// works: one skill's description changing draws that skill's row alone, though every listing arrives as new
// objects (a row takes its skill's fields); a switch turned with nothing it offers changing draws no row. At each place
// of that world: from a session the skills its agent gets under the switches,
// each its name, description and file, project ones first, then the files left out, listed where the session works;
// at Global This device's home's, a switch turned off taking its skills out; at a project where its defaults start new
// sessions. The part in a browser on the real server: `skills-form.test.ts` (the session's list on a phone).
// roam-test: server plugins/prompt/test/home-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { gone, present } from "../../../test/world-page.tsx";
import { useSwitchesInEffect } from "../composer-place.tsx";
import { type SkillsId, SkillsKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { SkillsSettings } from "../skills-form.tsx";
import { SkillsList } from "../skills-list.ts";
import { SWITCHES } from "../switches-form.tsx";
import { write } from "./prompt-case.node.ts";
import { listedAt, NO_ROUTE, promptPage, rowLines, seeded, setsOf, thisDevice, turned, WORK } from "./prompt-world.tsx";

/** A skill's file, `name` its folder's; without a description where there is none. */
const skill = (description?: string, more = "") =>
	description === undefined ? "Do it.\n" : `---\ndescription: ${description}\n${more}---\nDo it.\n`;

/** Pi's skills' part as a place's Settings face draws it at `place` (read only below Pi). */
function PartAt({
	place,
	skills,
	pi,
}: {
	readonly place: WorkspaceId;
	readonly skills: SkillsId;
	readonly pi: WorkspaceId;
}) {
	const hold = useThing(SkillsKind, place, skills, SWITCHES);
	return hold.kind === "ready" ? (
		<SkillsSettings
			held={hold.held}
			readOnly={place !== pi}
			kept={null}
			route={NO_ROUTE}
			thing={skills}
			workspace={place}
		/>
	) : null;
}

/** The part drawn at `at` over `files`, all it lists there. */
async function open(
	at: "pi" | "project" | "session",
	files: Readonly<Record<string, string>>,
	viewport: Viewport = DESKTOP,
) {
	const world = await promptPage({ files, viewport });
	const { page, pi, home } = world;
	const skills = await seeded(page, SkillsKind);
	page.render(<PartAt pi={pi} place={world[at]} skills={skills} />);
	await waitFor(() => assert.equal(listedAt(page, SkillsList).length, 1));
	await page.loaded();
	return { ...world, full: (path: string) => `${home}/${path}` };
}

describe("the skills a place's Settings list, on the page", () => {
	/** Ten project skills' files, the first one's description `first`. */
	const ten = (first: string) =>
		Object.fromEntries(
			Array.from({ length: 10 }, (_, n) => [
				`${WORK}/.agents/skills/skill-${n}/SKILL.md`,
				skill(n === 0 ? first : `Skill ${n}`),
			]),
		);

	it("draws only the skill that changed, and no row for a switch that changes nothing shown", async () => {
		const { page, full } = await open("session", ten("Reviews a change"));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-skills-skill]").length, 10));
		page.rendered("SkillRow");
		await write(ten("Reviews a change, line by line"));
		await page.screen.findByText(/line by line/);
		await page.loaded();
		assert.deepEqual(page.rendered("SkillRow"), [full(`${WORK}/.agents/skills/skill-0/SKILL.md`)]);
		page.rendered("Skills");
		await turned(page, SkillsKind, "user", false);
		await waitFor(() => assert.notEqual(page.rendered("Skills").length, 0));
		await page.loaded();
		assert.deepEqual(page.rendered("SkillRow"), [], "the user's switch offers none of them");
	});

	it("keeps skipped files and their sources when no skill can be mentioned", async () => {
		const name = "x".repeat(201);
		const named = `---\nname: ${name}\ndescription: Reviews\n---\nDo it.\n`;
		const entry = `${WORK}/.agents/skills/skill-0/SKILL.md`;
		const duplicate = ".config/pi/skills/review/SKILL.md";
		const { page, full } = await open("session", { [entry]: named, [duplicate]: named });
		await page.screen.findByText("No skills apply here.");
		assert.equal(page.screen.getByRole("heading").textContent, "Skipped skills");
		assert.deepEqual(
			[...document.querySelectorAll("[data-skills-skipped]")].map((row) => row.textContent),
			[
				`Project skills · ${full(entry)}\nIts name is too long to mention with @.`,
				`Home folder skills · ${full(duplicate)}\nIts name is taken by ${full(entry)}.`,
			],
		);
	});

	it("says which skill the agent gets only when mentioned", async () => {
		await open("session", {
			...ten("Reviews"),
			[`${WORK}/.agents/skills/skill-9/SKILL.md`]: skill("Skill 9", "disable-model-invocation: true\n"),
		});
		await waitFor(() => assert.equal(document.querySelectorAll("[data-skills-mention-only]").length, 1));
		assert.match(
			document.querySelector('[data-skills-skill="skill-9"]')?.textContent ?? "",
			/Only when mentioned with @/,
		);
	});
});

/** The working folder's project skill and a file left out, the user's. */
const REVIEW = `${WORK}/.pi/skills/review/SKILL.md`;
const BARE = `${WORK}/.pi/skills/bare/SKILL.md`;
const COMMIT = ".config/pi/skills/commit/SKILL.md";
const FILES = { [REVIEW]: skill("Reviews code."), [BARE]: skill(), [COMMIT]: skill("Writes commits.") };

// The browser's `skills-form.test.ts` keeps the session's list on a phone.
describe("the skills a place's Settings list, at each place", () => {
	const heading = async () => (await present("[data-skills-heading]")).textContent;

	it("lists the session's skills under the switches: name, description, file; then those left out (desktop)", async () => {
		const { page, session, work, full } = await open("session", FILES);
		assert.deepEqual(await rowLines('[data-skills-skill="review"]'), [
			"@review · Project skills",
			"Reviews code.",
			full(REVIEW),
		]);
		assert.deepEqual(await rowLines('[data-skills-skill="commit"]'), [
			"@commit · Home folder skills",
			"Writes commits.",
			full(COMMIT),
		]);
		assert.equal(await heading(), "Skills for this session");
		assert.deepEqual(
			page.screen.getAllByRole("heading").map((item) => item.textContent),
			["Skills for this session", "Skipped skills"],
		);
		assert.ok(page.screen.getAllByRole("switch").every((row) => row.hasAttribute("data-disabled")));
		assert.deepEqual(await rowLines(`[data-skills-skipped="${full(BARE)}"]`), [
			`Project skills · ${full(BARE)}`,
			"No description.",
		]);
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-skills-skill]")].map((row) => row.dataset.skillsSkill),
			["review", "commit"],
			"project skills first",
		);
		assert.deepEqual(
			listedAt(page, SkillsList),
			[{ workspace: session, machine: await thisDevice(page), folder: work }],
			"where the session works",
		);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`at Global, lists the home's skills and takes the user's out once their switch is turned off (${form})`, async () => {
			const { page, pi } = await open("pi", FILES, viewport);
			await present('[data-skills-skill="commit"]');
			assert.equal(await heading(), "Skills for new sessions");
			assert.deepEqual(
				listedAt(page, SkillsList),
				[{ workspace: pi, machine: await thisDevice(page), folder: HOME_FOLDER }],
				"This device's home",
			);
			await page.user.click(await present('[data-skills-switch="user"]'));
			assert.deepEqual(await rowLines('[data-skills-state="none"]'), ["No skills apply here."]);
			assert.deepEqual(setsOf(page), [{ user: false }], "the user's switch turned off");
			await gone("[data-skills-switch][data-disabled]");
			assert.ok(!document.querySelector("[data-error-line]"));
		});

		it(`lists what new sessions get at a project, where its defaults start them (${form})`, async () => {
			const { page, project, work } = await open("project", FILES, viewport);
			await present('[data-skills-skill="review"]');
			assert.equal(await heading(), "Skills for new sessions");
			assert.deepEqual(
				listedAt(page, SkillsList),
				[{ workspace: project, machine: await thisDevice(page), folder: work }],
				"where its defaults start",
			);
		});
	}
});

describe("the switches in effect, for the @ and / sources", () => {
	/** What `useSwitchesInEffect` answers, as text. */
	function Probe({ pi }: { readonly pi: WorkspaceId }) {
		const state = useSwitchesInEffect(pi, SkillsKind);
		return <p data-probe={state.kind}>{state.kind === "failed" ? state.error : ""}</p>;
	}

	it("say a switch that can't be read, so a source ends with why instead of searching for good", async () => {
		const { page, pi } = await promptPage();
		page.calls.refuseHolds(SkillsKind.contract, "the switch can't be read");
		page.render(<Probe pi={pi} />);
		await waitFor(() => assert.equal(document.querySelector<HTMLElement>("[data-probe]")?.dataset.probe, "failed"));
		assert.ok((document.querySelector("[data-probe]")?.textContent ?? "") !== "", "with its words");
	});
});
