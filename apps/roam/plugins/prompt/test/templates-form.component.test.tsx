// The prompt templates' Settings part (`templates-form.tsx`) at each place of the prompt world on the real server
// (`prompt-world.tsx`; the browser's `templates-form.test.ts`, ERNDL-1768): from a session the templates it offers
// under the switches, each its name, description, argument hint and file, project ones first, then a file left out
// with the template that took its name, listed where the session works; with the project switch off the user's
// template of that name listed instead; at Global This device's home's, the user's switch turned off taking them out;
// at a project where its defaults start new sessions. The browser keeps the session's list on a phone and the user's
// template once the project switch is off, as the real server finds the files.
// roam-test: server plugins/prompt/test/home-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BY, gone, present } from "../../../test/world-page.tsx";
import { type TemplatesId, TemplatesKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { SWITCHES } from "../switches-form.tsx";
import { TemplatesSettings } from "../templates-form.tsx";
import { TemplatesList } from "../templates-list.ts";
import { listedAt, NO_ROUTE, promptPage, rowLines, seeded, setsOf, thisDevice, turned, WORK } from "./prompt-world.tsx";

/** The templates' files below This device's home: the working folder's review and one the composer's `/compact` takes the
 * name of; the user's commit and their review of the same name. */
const REVIEW = `${WORK}/.pi/prompts/review.md`;
const COMPACT = `${WORK}/.pi/prompts/compact.md`;
const COMMIT = ".config/pi/prompts/commit.md";
const TAKEN = ".config/pi/prompts/review.md";
const FILES = {
	[REVIEW]: '---\ndescription: Reviews code.\nargument-hint: "[focus]"\n---\nReview it.\n',
	[COMPACT]: "---\ndescription: Summarizes.\n---\nSummarize it.\n",
	[COMMIT]: "---\ndescription: Writes commits.\n---\nCommit it.\n",
	[TAKEN]: "---\ndescription: The user's review.\n---\nReview it my way.\n",
};

/** Pi's templates' part as a place's Settings face draws it at `place` (read only below Pi). */
function PartAt({
	place,
	templates,
	pi,
}: {
	readonly place: WorkspaceId;
	readonly templates: TemplatesId;
	readonly pi: WorkspaceId;
}) {
	const hold = useThing(TemplatesKind, place, templates, SWITCHES);
	return hold.kind === "ready" ? (
		<TemplatesSettings
			held={hold.held}
			readOnly={place !== pi}
			kept={null}
			route={NO_ROUTE}
			thing={templates}
			workspace={place}
		/>
	) : null;
}

describe("the prompt templates a place's Settings list, at each place", () => {
	/** The part drawn at `at`, for the Pi's owner (or an Editor of it), all it lists there. */
	const open = async (at: "pi" | "project" | "session", viewport: Viewport = DESKTOP, as?: "outsider") => {
		const world = await promptPage({ files: FILES, viewport, ...(as === undefined ? {} : { as }) });
		const { page, pi, home } = world;
		const templates = await seeded(page, TemplatesKind);
		page.render(<PartAt pi={pi} place={world[at]} templates={templates} />);
		await present("[data-templates-heading]");
		await page.loaded();
		return { ...world, templates, full: (path: string) => `${home}/${path}` };
	};

	/** Turns switch `name` of the Pi's templates, at its source. */
	const turn = (page: ComponentPage, name: "user" | "project", on: boolean) => turned(page, TemplatesKind, name, on);
	const heading = () => document.querySelector("[data-templates-heading]")?.textContent;
	const texts = (page: ComponentPage) => page.screen.getAllByRole("heading").map((item) => item.textContent);

	it("lists the session's templates under the switches: name, description, argument hint, file; then those left out, `compact` the composer's own (desktop)", async () => {
		const { page, session, work, full } = await open("session");
		assert.deepEqual(await rowLines('[data-templates-template="review"]'), [
			"/review · Project templates",
			"Reviews code.",
			"Arguments: [focus]",
			full(REVIEW),
		]);
		assert.deepEqual(await rowLines('[data-templates-template="commit"]'), [
			"/commit · Home folder templates",
			"Writes commits.",
			full(COMMIT),
		]);
		assert.equal(heading(), "Templates for this session");
		assert.deepEqual(texts(page), ["Templates for this session", "Skipped templates"]);
		assert.ok(page.screen.getAllByRole("switch").every((row) => row.hasAttribute("data-disabled")));
		assert.deepEqual(await rowLines(`[data-templates-skipped="${full(TAKEN)}"]`), [
			`Home folder templates · ${full(TAKEN)}`,
			`Its name is taken by ${full(REVIEW)}.`,
		]);
		assert.deepEqual(await rowLines(`[data-templates-skipped="${full(COMPACT)}"]`), [
			`Project templates · ${full(COMPACT)}`,
			"/compact is the composer's own command.",
		]);
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-templates-template]")].map(
				(row) => row.dataset.templatesTemplate,
			),
			["review", "commit"],
			"project templates first",
		);
		assert.deepEqual(
			listedAt(page, TemplatesList),
			[{ workspace: session, machine: await thisDevice(page), folder: work }],
			"where the session works",
		);
	});

	it("lists the user's template of a name the project has too once the project switch is off (desktop)", async () => {
		const { page, full } = await open("session");
		await present(`[data-templates-skipped="${full(TAKEN)}"]`);
		// Pi's thing is read only from the session: turned at its source.
		await turn(page, "project", false);
		await gone("[data-templates-skipped]");
		assert.deepEqual(await rowLines('[data-templates-template="review"]'), [
			"/review · Home folder templates",
			"The user's review.",
			full(TAKEN),
		]);
		assert.deepEqual(texts(page), ["Templates for this session"]);
		await turn(page, "user", false);
		await present('[data-templates-state="none"]');
		assert.equal(page.screen.queryAllByRole("heading").length, 0);
		assert.equal(document.querySelectorAll("[data-templates-template], [data-templates-skipped]").length, 0);
	});

	it("keeps showing the saved sources and their results when Edit is withdrawn", async () => {
		const { page, pi, templates, full } = await open("pi", PHONE, "outsider");
		assert.equal(document.querySelectorAll("[data-templates-switch][data-disabled]").length, 0, "hers to turn");
		const party = { kind: "person", person: page.person } as const;
		// Hers on this thing alone: what the machine lets her look at stays.
		await page.things.setRole({ workspace: pi, thing: templates, party, role: "viewer", source: BY, by: BY });
		await waitFor(() => assert.equal(document.querySelectorAll("[data-templates-switch][data-disabled]").length, 2));
		await page.user.click(await present('[data-templates-switch="user"]'));
		assert.equal(document.querySelectorAll("[data-templates-switch][data-checked]").length, 2);
		assert.deepEqual(await rowLines('[data-templates-template="review"]'), [
			"/review · Home folder templates",
			"The user's review.",
			full(TAKEN),
		]);
		assert.deepEqual(setsOf(page), []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`at Global, lists the home's templates and takes the user's out once their switch is turned off (${form})`, async () => {
			const { page, pi } = await open("pi", viewport);
			await present('[data-templates-template="commit"]');
			assert.equal(heading(), "Templates for new sessions");
			assert.deepEqual(
				listedAt(page, TemplatesList),
				[{ workspace: pi, machine: await thisDevice(page), folder: HOME_FOLDER }],
				"This device's home",
			);
			await page.user.click(await present('[data-templates-switch="user"]'));
			assert.deepEqual(await rowLines('[data-templates-state="none"]'), ["No prompt templates apply here."]);
			assert.deepEqual(setsOf(page), [{ user: false }], "the user's switch turned off");
			await gone("[data-templates-switch][data-disabled]");
			assert.ok(!document.querySelector("[data-error-line]"));
		});

		it(`lists what new sessions offer at a project, where its defaults start them (${form})`, async () => {
			const { page, project, work } = await open("project", viewport);
			await present('[data-templates-template="review"]');
			assert.equal(heading(), "Templates for new sessions");
			assert.deepEqual(
				listedAt(page, TemplatesList),
				[{ workspace: project, machine: await thisDevice(page), folder: work }],
				"where its defaults start",
			);
		});
	}
});
