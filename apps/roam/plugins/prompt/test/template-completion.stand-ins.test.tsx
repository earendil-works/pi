// The prompt templates' `/` completion on page stand-ins (`template-completion.tsx`; `composer-stand-ins.tsx`: the
// session working in `WORK`, holding the project template `review` (argument hint `[focus]`), the user's template
// `revise` in This device's home; the browser's `template-completion.test.ts`, ERNDL-1768): `/` at the very start of a
// message lists it with its hint and description; `/` after text, or after a leading space, offers nothing; a pick
// inserts `/review ` as plain text, the caret after it; the start screen, before any session, offers it too, where
// new sessions there start; with the project switch off it is not offered; with no prompt templates thing in effect
// nothing is. The text goes in by `insertText` chunks. The browser keeps the phone's runs of the list, the pick and the
// project switch.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { FoundTemplates } from "../templates-list.ts";
import { byLocation, type PromptWorld, promptComposer, WORK } from "./composer-stand-ins.tsx";

/** The user's template, in This device's home. */
const REVISE = {
	name: "revise",
	description: "Revise the last answer.",
	path: "/home/anna/.config/pi/prompts/revise.md",
	source: "user",
} as const;

/** The world's templates: at `WORK` the project's `review` and the user's; at the home the user's. */
const TEMPLATES = byLocation<FoundTemplates>(
	{
		kind: "found",
		templates: [
			{
				name: "review",
				description: "Review the staged changes.",
				argumentHint: "[focus]",
				path: `${WORK}/.pi/prompts/review.md`,
				source: "project",
			},
			REVISE,
		],
	},
	{ kind: "found", templates: [REVISE] },
);

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** Opens the composer `at` at `viewport` over the world's templates (`world` changing it). */
async function open(viewport: Viewport, at: "session" | "start" = "session", world: PromptWorld = {}) {
	return promptComposer(viewport, { templates: TEMPLATES, ...world }, at, context, (each) => {
		page = each;
	});
}

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/** Writes `text` at the field's caret in one input, focusing it first. */
async function type(p: PageStandIns, text: string): Promise<void> {
	if (document.activeElement !== field()) await p.user.click(field());
	insertText(field(), text);
}

/** The field's text as the person sees it (the editor's zero-width characters and no-break spaces made plain). */
const fieldText = () => (field().textContent ?? "").replaceAll("\u200b", "").replaceAll("\u00a0", " ");

/** The suggestion `label` answering the current query. */
const item = (label: string) =>
	document.querySelector<HTMLElement>(`[data-suggestions]:not([data-stale]) [data-suggestion="${label}"]`);

/** Types `text` and asserts no list opened for it (the trigger's match is read in the render that shows the text). */
async function offersNothing(p: PageStandIns, text: string): Promise<void> {
	await type(p, text);
	await waitFor(() => assert.equal(fieldText(), text));
	assert.ok(document.querySelector("[data-suggestions]") === null, "no list");
}

describe("the prompt templates' `/` completion on stand-ins", () => {
	// The phone's run stays in the browser: the list at the very start of a phone's field.
	it("lists the templates at the very start of a message, with hint and description (desktop)", async () => {
		const { page: p } = await open(DESKTOP);
		await type(p, "/rev");
		await waitFor(() => assert.ok(item("review") !== null, "review offered"));
		assert.match(item("review")?.textContent ?? "", /\[focus\] · Review the staged changes/);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`offers nothing for a / after text (${look})`, async () => {
			const { page: p } = await open(viewport);
			await offersNothing(p, "use /rev");
		});

		it(`offers nothing for a / after a leading space (${look})`, async () => {
			const { page: p } = await open(viewport);
			await offersNothing(p, " /rev");
		});

		it(`lists the templates on the start screen, before any session (${look})`, async () => {
			const { page: p } = await open(viewport, "start");
			await type(p, "/rev");
			await waitFor(() => assert.ok(item("review") !== null, "review offered where new sessions start"));
		});

		it(`offers no templates where no prompt templates setting is in effect (${look})`, async () => {
			const { page: p } = await open(viewport, "session", { templatesHidden: true });
			await type(p, "/re");
			await waitFor(() =>
				assert.ok(
					document.querySelector("[data-suggestions]:not([data-stale])")?.textContent?.includes("Nothing found"),
					"nothing found",
				),
			);
			assert.ok(document.querySelector("[data-suggestion]") === null, "no template offered");
		});
	}

	// The phone's run stays in the browser: the caret after a pick and typing on.
	it("inserts the template's name and a space when picked, the caret after them (desktop)", async () => {
		const { page: p } = await open(DESKTOP);
		await type(p, "/rev");
		await waitFor(() => assert.ok(item("review") !== null, "review offered"));
		await p.user.click(item("review")!);
		await waitFor(() => assert.equal(fieldText(), "/review "));
		insertText(field(), "auth.ts");
		await waitFor(() => assert.equal(fieldText(), "/review auth.ts"));
		assert.ok(field().querySelector("[data-chip-id]") === null, "plain text, no chip");
	});

	// The phone's run stays in the browser: the switch turned on the real server.
	it("leaves out the project's templates while the project switch is off (desktop)", async () => {
		const { page: p, switches } = await open(DESKTOP);
		switches.templates.project.set(false);
		await type(p, "/re");
		// The user's template comes in the same report: the source answered without the project's.
		await waitFor(() => assert.ok(item("revise") !== null, "revise offered"));
		assert.ok(item("review") === null, "the project's template left out");
	});
});
