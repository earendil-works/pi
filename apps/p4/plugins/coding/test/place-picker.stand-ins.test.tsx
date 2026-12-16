// The start screen's Where (`place-picker.tsx`) on page stand-ins (`coding-stand-ins.tsx`), at both widths: its trigger
// names the screen's place, the rail selecting the place picked (none at Global); it opens the one picker frame (a
// popover on a desktop, a sheet on a phone) listing the places at and below the rail's root where the person may make a
// session (`RolePlaces`: Anna's own Admin at Pi), by path and name, the chosen one current, the sessions none; its
// search narrows the list by words; a pick closes it, names the place and moves no history (a phone's sheet: its open a
// step, the pick back over it); opened again it lists all, the pick current; a phone's Back closes the sheet, the start
// screen staying on its entry; its last row, New project…, opens the add sheet at the root. In a browser: the search's
// focus by width, the close by Escape on a desktop and by Back on a phone (`place-picker.test.ts`; ERNDL-1768,
// ERNDL-1738).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, P3, PI } from "../../../test/coding-stand-ins.tsx";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The places the open list shows, in order. */
function listed(): string {
	return [...document.querySelectorAll<HTMLElement>("[data-coding-where-popup] [data-coding-where-place]")]
		.map((row) => row.dataset.codingWherePlace)
		.join(" ");
}

/** The place the list marks as chosen (a chosen option is `aria-current="true"`, not the page shown). */
function current(): string | undefined {
	return document.querySelector<HTMLElement>(
		'[data-coding-where-popup] [data-coding-where-place][aria-current="true"]',
	)?.dataset.codingWherePlace;
}

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the start screen's Where on stand-ins (${form})`, () => {
		it(`lists where a session may be made, searched by words; a pick names it, the page left on its entry (${form})`, async () => {
			page = await codingStandIns({ address: at([PI]), viewport }, context);
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-coding-where="${PI}"]`)?.textContent, "Global", "Global"),
			);
			assert.ok(
				document.querySelector("[data-coding-item] [data-active]") === null,
				"no rail row selected at Global",
			);
			const moves = page.log.moves.length;
			await page.user.click(await present("[data-coding-where]"));
			// Pi first (nothing above it), then the project below it; the sessions are no place to make one in.
			await waitFor(() => assert.equal(listed(), `${PI} ${P3}`, "Pi and p3"));
			assert.equal(current(), PI, "the screen's place current");
			const query = await present("[data-coding-where-popup] [data-coding-where-query]");
			await page.user.type(query, "p3");
			await waitFor(() => assert.equal(listed(), P3, "p3 alone"));
			await page.user.click(await present(`[data-coding-where-place="${P3}"]`));
			await waitFor(() => assert.ok(document.querySelector("[data-coding-where-popup]") === null, "closed"));
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-coding-where="${P3}"]`)?.textContent, "p3", "p3 named"),
			);
			await present(`[data-coding-item='${P3}'] [data-active]`);
			// Opened again: afresh, the whole list, the pick current.
			await page.user.click(await present("[data-coding-where]"));
			await waitFor(() => assert.equal(listed(), `${PI} ${P3}`, "the whole list again"));
			assert.equal(current(), P3, "the pick current");
			if (viewport.phone) {
				// A sheet: Back closes it, the start screen stays.
				page.back();
				await waitFor(() =>
					assert.ok(document.querySelector("[data-coding-where-popup]") === null, "closed by Back"),
				);
				await present(`[data-coding-where="${P3}"]`);
				// A sheet's open is a step, the pick goes back over it, the second open a step again (the person's Back is not
				// the page's): the page stays on the start screen's entry.
				assert.deepEqual(
					page.log.moves.slice(moves).map(({ kind }) => kind),
					["push", "traverse", "push"],
					"each sheet a step, the pick back over it",
				);
				assert.equal(page.history.index, 0, "on the start screen's entry");
			} else assert.deepEqual(page.log.moves.slice(moves), [], "a desktop's popover moves no history");
			assert.equal(page.history.url, at([PI]), "the start screen's address");
			assert.deepEqual(page.errors, []);
		});

		it(`ends with New project…, the add sheet's project form at the root (${form})`, async () => {
			page = await codingStandIns({ address: at([PI, P3]), viewport }, context);
			await page.user.click(await present("[data-coding-where]"));
			await page.user.click(await present("[data-coding-where-popup] [data-coding-where-new-project]"));
			await waitFor(() =>
				assert.ok(document.querySelector("[data-coding-where-popup]") === null, "the list closed"),
			);
			await present(`[data-things-add-thing="${PI}"]`);
			assert.deepEqual(page.errors, []);
		});
	});
}
