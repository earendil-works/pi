// The prompt templates' `/` completion in a page of its own (`template-completion.tsx`; `prompt-world.tsx`: the
// session working in `WORK`, holding the project template `review` (argument hint `[focus]`), the user's template
// `revise` in This device's home; the browser's `template-completion.test.ts`, ERNDL-1768): `/` at the very start of a
// message lists it with its hint and description; `/` after text, or after a leading space, offers nothing; a pick
// inserts `/review ` as plain text, the caret after it; the start screen, before any session, offers it too, where
// new sessions there start; with the project switch off it is not offered; with no prompt templates thing in effect
// nothing is. The browser keeps the phone's runs of the list, the pick and the
// project switch.
// roam-test: server plugins/prompt/test/home-service.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { field, write as type } from "../../../test/mentions-page.tsx";
import { TemplatesKind } from "../contract.ts";
import { promptComposer, turned, WORK } from "./prompt-world.tsx";

/** The project's template where the session works, and the user's in This device's home. */
const FILES = {
	[`${WORK}/.pi/prompts/review.md`]:
		'---\ndescription: Review the staged changes.\nargument-hint: "[focus]"\n---\nReview the staged changes.\n',
	".config/pi/prompts/revise.md": "---\ndescription: Revise the last answer.\n---\nRevise the last answer.\n",
};

/** Opens the composer `at` at `viewport` over them; `hidden`: the Pi's templates in effect nowhere below it. */
const open = (viewport: Viewport, at: "session" | "start" = "session", hidden = false) =>
	promptComposer({ viewport, at, files: FILES }, async ({ pi, project, things }) => {
		if (!hidden) return {};
		const thing = (await things.placesIn(pi)).find(({ kind }) => kind === TemplatesKind.name)!.thing;
		await things.setSwitch({ workspace: project, item: { kind: "thing", thing }, shown: false });
		return {};
	});

/** The field's text as the person sees it (the editor's zero-width characters and no-break spaces made plain). */
const fieldText = () => (field().textContent ?? "").replaceAll("\u200b", "").replaceAll("\u00a0", " ");

/** The suggestion `label` answering the current query. */
const item = (label: string) =>
	document.querySelector<HTMLElement>(`[data-suggestions]:not([data-stale]) [data-suggestion="${label}"]`);

/** Types `text` and asserts no list opened for it (the trigger's match is read in the render that shows the text). */
async function offersNothing(page: ComponentPage, text: string): Promise<void> {
	await type(page, text);
	await waitFor(() => assert.equal(fieldText(), text));
	await page.loaded();
	assert.ok(document.querySelector("[data-suggestions]") === null, "no list");
}

describe("the prompt templates' `/` completion", () => {
	// The phone's run stays in the browser: the list at the very start of a phone's field.
	it("lists the templates at the very start of a message, with hint and description (desktop)", async () => {
		const { page } = await open(DESKTOP);
		await type(page, "/rev");
		await waitFor(() => assert.ok(item("review") !== null, "review offered"));
		assert.match(item("review")?.textContent ?? "", /\[focus\] · Review the staged changes/);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`offers nothing for a / after text (${look})`, async () => {
			const { page } = await open(viewport);
			await offersNothing(page, "use /rev");
		});

		it(`offers nothing for a / after a leading space (${look})`, async () => {
			const { page } = await open(viewport);
			await offersNothing(page, " /rev");
		});

		it(`lists the templates on the start screen, before any session (${look})`, async () => {
			const { page } = await open(viewport, "start");
			await type(page, "/rev");
			await waitFor(() => assert.ok(item("review") !== null, "review offered where new sessions start"));
		});

		it(`offers no templates where no prompt templates setting is in effect (${look})`, async () => {
			const { page } = await open(viewport, "session", true);
			await type(page, "/re");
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
		const { page } = await open(DESKTOP);
		await type(page, "/rev");
		await waitFor(() => assert.ok(item("review") !== null, "review offered"));
		await page.user.click(item("review")!);
		await waitFor(() => assert.equal(fieldText(), "/review "));
		await type(page, "auth.ts");
		await waitFor(() => assert.equal(fieldText(), "/review auth.ts"));
		assert.ok(field().querySelector("[data-chip-id]") === null, "plain text, no chip");
	});

	// The phone's run stays in the browser: the switch turned on the real server.
	it("leaves out the project's templates while the project switch is off (desktop)", async () => {
		const { page } = await open(DESKTOP);
		await turned(page, TemplatesKind, "project", false);
		await type(page, "/re");
		// The user's template comes in the same report: the source answered without the project's.
		await waitFor(() => assert.ok(item("revise") !== null, "revise offered"));
		assert.ok(item("review") === null, "the project's template left out");
	});
});
