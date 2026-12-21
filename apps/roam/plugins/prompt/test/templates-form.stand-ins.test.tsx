// The prompt templates' Settings part (`templates-form.tsx`) at each place of the place world on page stand-ins
// (`place-stand-ins.tsx`; the browser's `templates-form.test.ts`, ERNDL-1768): from a session the templates it offers
// under the switches, each its name, description, argument hint and file, project ones first, then a file left out
// with the template that took its name, listed where the session works; with the project switch off the user's
// template of that name listed instead; at Global This device's home's, the user's switch turned off taking them out;
// at a project where its defaults start new sessions. The browser keeps the session's list on a phone and the user's
// template once the project switch is off, as the real server finds the files.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { TemplatesKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { SWITCHES } from "../switches-form.tsx";
import { TemplatesSettings } from "../templates-form.tsx";
import { type FoundTemplates, TemplateOrder, TemplatesList } from "../templates-list.ts";
import { listsByFolder } from "./list-stand-ins.ts";
import { MACHINE, PI, PROJECT, placeStandIns, readOnlyAt, SESSION, thingAtPi, WORK } from "./place-stand-ins.tsx";

const templates = ids.thing("templates", TemplatesKind);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The templates' files: the working folder's review, the user's commit and their review of the same name. */
const REVIEW = `${WORK}/.pi/prompts/review.md`;
const COMMIT = "/home/anna/.config/pi/prompts/commit.md";
const TAKEN = "/home/anna/.config/pi/prompts/review.md";
/** A project template the composer's own `/compact` takes the name of. */
const COMPACT = `${WORK}/.pi/prompts/compact.md`;

/** The user's templates, found at every location. */
const USERS: FoundTemplates["templates"] = [
	{ name: "commit", description: "Writes commits.", path: COMMIT, source: "user" },
	{ name: "review", description: "The user's review.", path: TAKEN, source: "user" },
];

/** What the server finds at each location: the working folder's template before the user's; at the home, the user's. */
function foundAt(folder: string): FoundTemplates {
	if (folder === HOME_FOLDER) return { kind: "found", templates: USERS };
	if (folder !== WORK) throw new Error(`templates-form: no templates asked at "${folder}"`);
	return {
		kind: "found",
		templates: [
			{ name: "review", description: "Reviews code.", argumentHint: "[focus]", path: REVIEW, source: "project" },
			{ name: "compact", description: "Summarizes.", path: COMPACT, source: "project" },
			...USERS,
		],
	};
}

/** Pi's templates' part as a place's Settings face draws it at `place` (read only below Pi). */
function PartAt({ place }: { readonly place: WorkspaceId }) {
	const hold = useThing(TemplatesKind, place, templates, SWITCHES);
	return hold.kind === "ready" ? (
		<TemplatesSettings
			held={hold.held}
			readOnly={readOnlyAt(place)}
			kept={null}
			route={NO_ROUTE}
			thing={templates}
			workspace={place}
		/>
	) : null;
}

describe("the prompt templates a place's Settings list, at each place, on stand-ins", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The switches of Pi's templates in the case. */
	let switches: {
		readonly user: ReturnType<typeof standInValue<boolean>>;
		readonly project: ReturnType<typeof standInValue<boolean>>;
	};

	/** The world with Pi's templates (Anna may edit them), the part drawn at `place`. */
	const open = async (place: WorkspaceId, viewport: Viewport = DESKTOP) => {
		switches = { user: standInValue(true), project: standInValue(true) };
		const lists = listsByFolder(
			"templates",
			TemplateOrder,
			[HOME_FOLDER, WORK],
			(folder) => foundAt(folder).templates,
		);
		page = await placeStandIns(
			{
				thing: thingAtPi(templates, TemplatesKind.name, ["read", "edit"]),
				viewport,
				serve: [
					standIn(TemplatesKind, ({ self }) => ({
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
								TemplatesList,
								({ folder }, _principal, _admitted, self) => ({
									status: constant("found" as const),
									templates: lists.at(folder).list(self, "templates").value,
								}),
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

	/** The heading over the templates, once it shows. */
	const heading = async () => {
		await waitFor(() => assert.ok(document.querySelector("[data-templates-heading]") !== null, "the heading"));
		return document.querySelector("[data-templates-heading]")?.textContent;
	};

	/** The locations the part listed, as its holds of `TemplatesList` name them. */
	const listedAt = (p: PageStandIns) =>
		p.frames
			.holds()
			.filter((hold) => hold.contract === TemplatesList.name)
			.map((hold) => JSON.parse(hold.params));

	it("lists the session's templates under the switches: name, description, argument hint, file; then those left out, `compact` the composer's own (desktop)", async () => {
		const p = await open(SESSION);
		assert.deepEqual(await rowLines('[data-templates-template="review"]'), [
			"/review · Project templates",
			"Reviews code.",
			"Arguments: [focus]",
			REVIEW,
		]);
		assert.deepEqual(await rowLines('[data-templates-template="commit"]'), [
			"/commit · Home folder templates",
			"Writes commits.",
			COMMIT,
		]);
		assert.equal(await heading(), "Templates for this session");
		assert.deepEqual(
			p.screen.getAllByRole("heading").map((item) => item.textContent),
			["Templates for this session", "Skipped templates"],
		);
		assert.ok(p.screen.getAllByRole("switch").every((row) => row.hasAttribute("data-disabled")));
		assert.deepEqual(await rowLines(`[data-templates-skipped="${TAKEN}"]`), [
			`Home folder templates · ${TAKEN}`,
			`Its name is taken by ${REVIEW}.`,
		]);
		assert.deepEqual(await rowLines(`[data-templates-skipped="${COMPACT}"]`), [
			`Project templates · ${COMPACT}`,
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
			listedAt(p),
			[{ workspace: SESSION, machine: MACHINE, folder: WORK }],
			"where the session works",
		);
		assert.deepEqual(p.errors, []);
	});

	it("lists the user's template of a name the project has too once the project switch is off (desktop)", async () => {
		const p = await open(SESSION);
		await rowLines(`[data-templates-skipped="${TAKEN}"]`);
		// Pi's thing is read only from the session: turned at its source.
		switches.project.set(false);
		await waitFor(() => assert.ok(document.querySelector("[data-templates-skipped]") === null, "nothing left out"));
		assert.deepEqual(await rowLines('[data-templates-template="review"]'), [
			"/review · Home folder templates",
			"The user's review.",
			TAKEN,
		]);
		assert.equal(p.screen.getByRole("heading").textContent, "Templates for this session");
		switches.user.set(false);
		await rowLines('[data-templates-state="none"]');
		assert.equal(p.screen.queryAllByRole("heading").length, 0);
		assert.equal(document.querySelectorAll("[data-templates-template], [data-templates-skipped]").length, 0);
		assert.deepEqual(p.errors, []);
	});

	it("keeps showing the saved sources and their results when Edit is withdrawn", async () => {
		const p = await open(PI, PHONE);
		await heading();
		p.behavior.setTicks(templates, ["read"]);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-templates-switch][data-disabled]").length, 2));
		await p.user.click(p.screen.getByRole("switch", { name: "Home folder templates" }));
		assert.equal(document.querySelectorAll("[data-templates-switch][data-checked]").length, 2);
		assert.deepEqual(await rowLines('[data-templates-template="review"]'), [
			"/review · Home folder templates",
			"The user's review.",
			TAKEN,
		]);
		assert.deepEqual(
			p.log.calls.filter((call) => call.method === "set"),
			[],
		);
		assert.deepEqual(p.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`at Global, lists the home's templates and takes the user's out once their switch is turned off (${form})`, async () => {
			const p = await open(PI, viewport);
			await rowLines('[data-templates-template="commit"]');
			assert.equal(await heading(), "Templates for new sessions");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: PI, machine: MACHINE, folder: HOME_FOLDER }],
				"This device's home",
			);
			await p.user.click(document.querySelector<HTMLElement>('[data-templates-switch="user"]')!);
			assert.deepEqual(await rowLines('[data-templates-state="none"]'), ["No prompt templates apply here."]);
			assert.deepEqual(
				p.log.calls.filter((call) => call.method === "set").map((call) => call.args),
				[{ user: false }],
				"the user's switch turned off",
			);
			await waitFor(() => assert.ok(!document.querySelector("[data-templates-switch][data-disabled]")));
			assert.ok(!document.querySelector("[data-error-line]"));
			assert.deepEqual(p.errors, []);
		});

		it(`lists what new sessions offer at a project, where its defaults start them (${form})`, async () => {
			const p = await open(PROJECT, viewport);
			await rowLines('[data-templates-template="review"]');
			assert.equal(await heading(), "Templates for new sessions");
			assert.deepEqual(
				listedAt(p),
				[{ workspace: PROJECT, machine: MACHINE, folder: WORK }],
				"where its defaults start",
			);
			assert.deepEqual(p.errors, []);
		});
	}
});
